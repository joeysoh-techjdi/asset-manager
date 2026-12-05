import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Category } from '../categories/entities/category.entity.js';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../common/sqlite-errors.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { Location } from '../locations/entities/location.entity.js';
import { CreateAssetDto } from './dto/create-asset.dto.js';
import {
  AssetSort,
  ListAssetsQueryDto,
  SortOrder,
} from './dto/list-assets-query.dto.js';
import { UpdateAssetDto } from './dto/update-asset.dto.js';
import { Asset, HolderType } from './entities/asset.entity.js';

type AssetChanges = Partial<
  Pick<
    Asset,
    | 'serialNumber'
    | 'categoryId'
    | 'description'
    | 'brand'
    | 'holderType'
    | 'holderId'
  >
>;

@Injectable()
export class AssetsService {
  constructor(
    @InjectRepository(Asset)
    private readonly assets: Repository<Asset>,
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectRepository(Employee)
    private readonly employees: Repository<Employee>,
    @InjectRepository(Location)
    private readonly locations: Repository<Location>,
  ) {}

  async create(dto: CreateAssetDto): Promise<Asset> {
    if (await this.assets.existsBy({ serialNumber: dto.serialNumber })) {
      throw this.duplicateSerialNumber(dto.serialNumber);
    }
    await this.getCategoryOrFail(dto.categoryId);
    await this.checkHolder(dto.holderType, dto.holderId);

    let assetId: number;
    try {
      const result = await this.assets.insert({
        serialNumber: dto.serialNumber,
        categoryId: dto.categoryId,
        description: dto.description ?? null,
        brand: dto.brand,
        holderType: dto.holderType,
        holderId: dto.holderId,
      });
      assetId = (result.identifiers[0] as Pick<Asset, 'assetId'>).assetId;
    } catch (error) {
      throw this.mapDatabaseError(error, dto);
    }
    // Read it back so the response includes the category, the holder's name
    // and the timestamps.
    return this.findOne(assetId);
  }

  findAll(): Promise<Asset[]> {
    return this.assets.find({ order: { assetId: 'ASC' } });
  }

  /**
   * The assets in the order the query asks for, only one page of them when it
   * gives a pageSize, and how many there are in all. The database does the
   * sorting and paging, so only that page is read.
   */
  async findPage(
    query: ListAssetsQueryDto,
  ): Promise<{ assets: Asset[]; total: number }> {
    if (query.page !== undefined && query.pageSize === undefined) {
      throw new BadRequestException('page needs pageSize');
    }
    const direction = query.order === SortOrder.Desc ? 'DESC' : 'ASC';
    // The same rows as find(): assets that are not deleted, each with its
    // category (a deleted one is left out) and holderName.
    const select = this.assets
      .createQueryBuilder('asset')
      .leftJoinAndSelect('asset.category', 'category');
    // Brand and category name ignore case, so "acme" sorts among the As. The
    // asset ID breaks ties, so the order is the same every time, and pages
    // neither overlap nor skip an asset.
    if (query.sort === AssetSort.Brand) {
      select
        .orderBy('asset.brand COLLATE NOCASE', direction)
        .addOrderBy('asset.assetId', 'ASC');
    } else if (query.sort === AssetSort.Category) {
      select
        .orderBy('category.name COLLATE NOCASE', direction)
        .addOrderBy('asset.assetId', 'ASC');
    } else {
      select.orderBy('asset.assetId', direction);
    }
    if (query.pageSize !== undefined) {
      const page = query.page ?? 1;
      select.offset((page - 1) * query.pageSize).limit(query.pageSize);
    }
    const [assets, total] = await select.getManyAndCount();
    return { assets, total };
  }

  async findOne(assetId: number): Promise<Asset> {
    const asset = await this.assets.findOneBy({ assetId });
    if (!asset) throw new NotFoundException(`Asset ${assetId} not found`);
    return asset;
  }

  async update(assetId: number, dto: UpdateAssetDto): Promise<Asset> {
    // A holderId alone would be read against the asset's current holderType,
    // which the client may not have meant.
    if ((dto.holderType === undefined) !== (dto.holderId === undefined)) {
      throw new BadRequestException(
        'Send holderType and holderId together, or neither',
      );
    }
    const asset = await this.findOne(assetId);
    // Optimistic locking: the client must send the version it last read.
    if (asset.version !== dto.version) {
      throw this.versionConflict('update', assetId, dto.version, asset.version);
    }
    const changes = definedOnly(dto);

    if (
      changes.serialNumber !== undefined &&
      changes.serialNumber !== asset.serialNumber &&
      (await this.assets.existsBy({ serialNumber: changes.serialNumber }))
    ) {
      throw this.duplicateSerialNumber(changes.serialNumber);
    }
    if (changes.categoryId !== undefined) {
      await this.getCategoryOrFail(changes.categoryId);
    }
    if (changes.holderType !== undefined && changes.holderId !== undefined) {
      await this.checkHolder(changes.holderType, changes.holderId);
    }
    if (Object.keys(changes).length === 0) return asset;

    // One UPDATE ... WHERE assetId AND version AND not deleted. The version in
    // the WHERE catches a change that lands between the check above and this
    // statement; TypeORM also sets version = version + 1 and updatedAt.
    // (Not save() on the loaded entity: save() would let the old eager-loaded
    // `category` override the new categoryId.)
    try {
      const result = await this.assets.update(
        { assetId, version: dto.version, deletedAt: IsNull() },
        changes,
      );
      if (!result.affected) {
        throw await this.versionConflictOrNotFound(
          'update',
          assetId,
          dto.version,
        );
      }
    } catch (error) {
      throw this.mapDatabaseError(error, changes);
    }
    return this.findOne(assetId);
  }

  /**
   * Soft delete: sets deletedAt and keeps the row, but only if the asset is
   * still at the version the client sent. One UPDATE ... WHERE assetId AND
   * version AND deletedAt IS NULL (softDelete() adds the last part itself), so
   * the check and the delete cannot be separated by another change.
   */
  async remove(assetId: number, version: number): Promise<void> {
    const result = await this.assets.softDelete({ assetId, version });
    if (!result.affected) {
      throw await this.versionConflictOrNotFound('delete', assetId, version);
    }
  }

  /**
   * 409 with the usual error body plus `currentVersion`, which tells clients
   * this is a version conflict rather than a duplicate serial number.
   */
  private versionConflict(
    action: 'update' | 'delete',
    assetId: number,
    sentVersion: number,
    currentVersion: number,
  ): ConflictException {
    return new ConflictException({
      statusCode: HttpStatus.CONFLICT,
      error: 'Conflict',
      message:
        `Asset ${assetId} has been updated by someone else: you sent version ${sentVersion}, ` +
        `but it is now at version ${currentVersion}. ` +
        (action === 'delete'
          ? 'It was not deleted. Reload it and check it before deleting it.'
          : 'Reload it and try again.'),
      currentVersion,
    });
  }

  /**
   * After a guarded UPDATE matched no row: is the asset gone (404), or at
   * another version (409)?
   */
  private async versionConflictOrNotFound(
    action: 'update' | 'delete',
    assetId: number,
    sentVersion: number,
  ): Promise<HttpException> {
    const current = await this.assets.findOneBy({ assetId });
    return current
      ? this.versionConflict(action, assetId, sentVersion, current.version)
      : new NotFoundException(`Asset ${assetId} not found`);
  }

  /**
   * 400, not 404: the bad value is in the request body, not the URL. A
   * deleted category is named, since the client may still be showing it.
   */
  private async getCategoryOrFail(categoryId: number): Promise<Category> {
    const category = await this.categories.findOne({
      select: { categoryId: true, name: true, deletedAt: true },
      where: { categoryId },
      withDeleted: true,
    });
    if (!category) {
      throw new BadRequestException(`Category ${categoryId} does not exist`);
    }
    if (category.deletedAt) {
      throw new BadRequestException(
        `Category ${category.name} has been deleted`,
      );
    }
    return category;
  }

  /**
   * The holder must be a location or employee that is not deleted: 400, as
   * for the category. holderId can point to either table, so the database
   * has no foreign key for it, and this check is what keeps it valid.
   *
   * It is a check before the write, as for the category: a request that
   * deletes the holder at the same moment can still get in between, and the
   * asset then keeps its deleted holder until it is moved.
   */
  private async checkHolder(
    holderType: HolderType,
    holderId: number,
  ): Promise<void> {
    let found: { name: string; deleted: boolean } | null;
    let noun: string;
    if (holderType === HolderType.Employee) {
      noun = 'Employee';
      const employee = await this.employees.findOne({
        select: { employeeId: true, name: true, deletedAt: true },
        where: { employeeId: holderId },
        withDeleted: true,
      });
      found = employee && {
        name: employee.name,
        deleted: Boolean(employee.deletedAt),
      };
    } else {
      noun = 'Location';
      const location = await this.locations.findOne({
        select: { locationId: true, description: true, deletedAt: true },
        where: { locationId: holderId },
        withDeleted: true,
      });
      found = location && {
        name: location.description,
        deleted: Boolean(location.deletedAt),
      };
    }
    if (!found) {
      throw new BadRequestException(`${noun} ${holderId} does not exist`);
    }
    if (found.deleted) {
      throw new BadRequestException(`${noun} ${found.name} has been deleted`);
    }
  }

  private duplicateSerialNumber(serialNumber: string): ConflictException {
    return new ConflictException(
      `Serial number ${serialNumber} already exists`,
    );
  }

  private mapDatabaseError(error: unknown, input: AssetChanges): unknown {
    if (isUniqueViolation(error)) {
      return input.serialNumber
        ? this.duplicateSerialNumber(input.serialNumber)
        : new ConflictException('Asset already exists');
    }
    if (isForeignKeyViolation(error)) {
      return new BadRequestException(
        input.categoryId !== undefined
          ? `Category ${input.categoryId} does not exist`
          : 'Category does not exist',
      );
    }
    return error;
  }
}

/**
 * Keeps only the fields the client sent. DTO instances carry every declared
 * property (as `undefined` when not sent), and those must not reach the UPDATE.
 */
function definedOnly(dto: UpdateAssetDto): AssetChanges {
  const changes: AssetChanges = {};
  if (dto.serialNumber !== undefined) changes.serialNumber = dto.serialNumber;
  if (dto.categoryId !== undefined) changes.categoryId = dto.categoryId;
  if (dto.description !== undefined) changes.description = dto.description;
  if (dto.brand !== undefined) changes.brand = dto.brand;
  if (dto.holderType !== undefined) changes.holderType = dto.holderType;
  if (dto.holderId !== undefined) changes.holderId = dto.holderId;
  return changes;
}
