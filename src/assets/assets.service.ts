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
import { CreateAssetDto } from './dto/create-asset.dto.js';
import { UpdateAssetDto } from './dto/update-asset.dto.js';
import { Asset } from './entities/asset.entity.js';

type AssetChanges = Partial<
  Pick<
    Asset,
    'serialNumber' | 'categoryCode' | 'description' | 'brand' | 'location'
  >
>;

@Injectable()
export class AssetsService {
  constructor(
    @InjectRepository(Asset)
    private readonly assets: Repository<Asset>,
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
  ) {}

  async create(dto: CreateAssetDto): Promise<Asset> {
    if (await this.assets.existsBy({ serialNumber: dto.serialNumber })) {
      throw this.duplicateSerialNumber(dto.serialNumber);
    }
    await this.getCategoryOrFail(dto.categoryCode);

    let assetId: number;
    try {
      const result = await this.assets.insert({
        serialNumber: dto.serialNumber,
        categoryCode: dto.categoryCode,
        description: dto.description ?? null,
        brand: dto.brand,
        location: dto.location,
      });
      assetId = (result.identifiers[0] as Pick<Asset, 'assetId'>).assetId;
    } catch (error) {
      throw this.mapDatabaseError(error, dto);
    }
    // Read it back so the response includes the category and the timestamps.
    return this.findOne(assetId);
  }

  findAll(): Promise<Asset[]> {
    return this.assets.find({ order: { assetId: 'ASC' } });
  }

  async findOne(assetId: number): Promise<Asset> {
    const asset = await this.assets.findOneBy({ assetId });
    if (!asset) throw new NotFoundException(`Asset ${assetId} not found`);
    return asset;
  }

  async update(assetId: number, dto: UpdateAssetDto): Promise<Asset> {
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
    if (changes.categoryCode !== undefined) {
      await this.getCategoryOrFail(changes.categoryCode);
    }
    if (Object.keys(changes).length === 0) return asset;

    // One UPDATE ... WHERE assetId AND version AND not deleted. The version in
    // the WHERE catches a change that lands between the check above and this
    // statement; TypeORM also sets version = version + 1 and updatedAt.
    // (Not save() on the loaded entity: save() would let the old eager-loaded
    // `category` override the new code.)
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

  /** 400, not 404: the bad value is in the request body, not the URL. */
  private async getCategoryOrFail(categoryCode: string): Promise<Category> {
    const category = await this.categories.findOneBy({ code: categoryCode });
    if (!category) {
      throw new BadRequestException(`Category ${categoryCode} does not exist`);
    }
    return category;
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
        input.categoryCode
          ? `Category ${input.categoryCode} does not exist`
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
  if (dto.categoryCode !== undefined) changes.categoryCode = dto.categoryCode;
  if (dto.description !== undefined) changes.description = dto.description;
  if (dto.brand !== undefined) changes.brand = dto.brand;
  if (dto.location !== undefined) changes.location = dto.location;
  return changes;
}
