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

/**
 * The table each kind of holder is in, for the guarded writes below. Names
 * come from here, never from the request.
 */
const HOLDER_TABLES = {
  [HolderType.Employee]: { table: 'employees', id: 'employeeId' },
  [HolderType.Location]: { table: 'locations', id: 'locationId' },
} as const;

/**
 * SQL that is true while the row `id` = `placeholder` of `table` exists and
 * is not deleted: the condition a guarded INSERT or UPDATE writes under.
 */
function existsAndNotDeleted(
  table: string,
  id: string,
  placeholder: string,
): string {
  return `EXISTS (SELECT 1 FROM "${table}" WHERE "${table}"."${id}" = ${placeholder} AND "${table}"."deletedAt" IS NULL)`;
}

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

    // One INSERT ... SELECT ... WHERE: the row goes in only while its category
    // and its holder exist and are not deleted, checked by the same statement.
    // A delete of either is one guarded statement too, refused while an asset
    // uses it, so whichever comes first wins and the other is refused: no
    // asset can point to a deleted category or holder. TypeORM's insert()
    // takes no WHERE, so this one is SQL.
    const holder = HOLDER_TABLES[dto.holderType];
    let rows: Pick<Asset, 'assetId'>[];
    try {
      rows = await this.assets.query(
        `INSERT INTO "assets" ("serialNumber", "categoryId", "description", "brand", "holderType", "holderId")
         SELECT ?, ?, ?, ?, ?, ?
         WHERE ${existsAndNotDeleted('categories', 'categoryId', '?')}
           AND ${existsAndNotDeleted(holder.table, holder.id, '?')}
         RETURNING "assetId"`,
        [
          dto.serialNumber,
          dto.categoryId,
          dto.description ?? null,
          dto.brand,
          dto.holderType,
          dto.holderId,
          dto.categoryId,
          dto.holderId,
        ],
      );
    } catch (error) {
      throw this.mapDatabaseError(error, dto);
    }
    if (rows.length === 0) throw await this.referenceProblem(dto);
    // Read it back so the response includes the category, the holder's name
    // and the timestamps.
    return this.findOne(rows[0].assetId);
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
    if (Object.keys(changes).length === 0) return asset;

    // One UPDATE ... WHERE assetId AND version AND not deleted, and, when the
    // category or the holder changes, while the new one exists and is not
    // deleted, as in create(). The version in the WHERE catches a change that
    // lands between the check above and this statement; TypeORM also sets
    // version = version + 1 and updatedAt. (Not save() on the loaded entity:
    // save() would let the old eager-loaded `category` override the new
    // categoryId.)
    const update = this.assets
      .createQueryBuilder()
      .update()
      .set(changes)
      .where({ assetId, version: dto.version, deletedAt: IsNull() });
    if (changes.categoryId !== undefined) {
      update.andWhere(
        existsAndNotDeleted('categories', 'categoryId', ':newCategoryId'),
        { newCategoryId: changes.categoryId },
      );
    }
    if (changes.holderType !== undefined && changes.holderId !== undefined) {
      const holder = HOLDER_TABLES[changes.holderType];
      update.andWhere(
        existsAndNotDeleted(holder.table, holder.id, ':newHolderId'),
        { newHolderId: changes.holderId },
      );
    }
    let affected: number | undefined;
    try {
      affected = (await update.execute()).affected;
    } catch (error) {
      throw this.mapDatabaseError(error, changes);
    }
    if (!affected)
      throw await this.updateProblem(assetId, dto.version, changes);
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
   * After the guarded UPDATE in update() matched no row: is the asset gone
   * (404), at another version (409), or is its new category or holder
   * missing or deleted (400)?
   */
  private async updateProblem(
    assetId: number,
    sentVersion: number,
    changes: AssetChanges,
  ): Promise<HttpException> {
    const current = await this.assets.findOneBy({ assetId });
    if (!current) return new NotFoundException(`Asset ${assetId} not found`);
    if (current.version !== sentVersion) {
      return this.versionConflict(
        'update',
        assetId,
        sentVersion,
        current.version,
      );
    }
    return this.referenceProblem(changes);
  }

  /**
   * After a guarded delete matched no row: is the asset gone (404), or at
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
   * A guarded INSERT or UPDATE wrote nothing although the asset was fine: its
   * category or its holder is missing or deleted. Says which, by reading
   * them again.
   */
  private async referenceProblem(
    changes: AssetChanges,
  ): Promise<HttpException> {
    if (changes.categoryId !== undefined) {
      const problem = await this.categoryProblem(changes.categoryId);
      if (problem) return problem;
    }
    if (changes.holderType !== undefined && changes.holderId !== undefined) {
      const problem = await this.holderProblem(
        changes.holderType,
        changes.holderId,
      );
      if (problem) return problem;
    }
    // Both are fine when read again. Nothing brings a deleted row back, so
    // this should not happen; if it does, the client can simply retry.
    return new ConflictException(
      'The category or holder changed while the asset was being saved. Try again.',
    );
  }

  /**
   * Why the category cannot be used, or null when it can. 400, not 404: the
   * bad value is in the request body, not the URL. A deleted category is
   * named, since the client may still be showing it.
   */
  private async categoryProblem(
    categoryId: number,
  ): Promise<BadRequestException | null> {
    const category = await this.categories.findOne({
      select: { categoryId: true, name: true, deletedAt: true },
      where: { categoryId },
      withDeleted: true,
    });
    if (!category) {
      return new BadRequestException(`Category ${categoryId} does not exist`);
    }
    if (category.deletedAt) {
      return new BadRequestException(
        `Category ${category.name} has been deleted`,
      );
    }
    return null;
  }

  /**
   * Why the holder cannot be used, or null when it can: it must be a location
   * or employee that is not deleted (400, as for the category). holderId can
   * point to either table, so the database has no foreign key for it; the
   * guarded writes above are what keep it valid.
   */
  private async holderProblem(
    holderType: HolderType,
    holderId: number,
  ): Promise<BadRequestException | null> {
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
      return new BadRequestException(`${noun} ${holderId} does not exist`);
    }
    if (found.deleted) {
      return new BadRequestException(`${noun} ${found.name} has been deleted`);
    }
    return null;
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
