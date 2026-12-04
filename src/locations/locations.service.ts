import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { Asset, HolderType } from '../assets/entities/asset.entity.js';
import { itOrThem, plural } from '../common/plural.js';
import { isUniqueViolation } from '../common/sqlite-errors.js';
import { CreateLocationDto } from './dto/create-location.dto.js';
import { UpdateLocationDto } from './dto/update-location.dto.js';
import { Location } from './entities/location.entity.js';

@Injectable()
export class LocationsService {
  constructor(
    @InjectRepository(Location)
    private readonly locations: Repository<Location>,
    @InjectRepository(Asset)
    private readonly assets: Repository<Asset>,
  ) {}

  async create(dto: CreateLocationDto): Promise<Location> {
    const { description } = dto;
    if (await this.locations.existsBy({ description })) {
      throw this.duplicate(description);
    }
    let locationId: number;
    try {
      const result = await this.locations.insert({ description });
      locationId = (result.identifiers[0] as Pick<Location, 'locationId'>)
        .locationId;
    } catch (error) {
      throw this.mapDatabaseError(error, description);
    }
    return { locationId, description };
  }

  /** The locations that are not deleted, by description. */
  findAll(): Promise<Location[]> {
    return this.locations.find({ order: { description: 'ASC' } });
  }

  /** 404 for a deleted location too. */
  async findOne(locationId: number): Promise<Location> {
    const location = await this.locations.findOneBy({ locationId });
    if (!location) throw this.notFound(locationId);
    return location;
  }

  async update(locationId: number, dto: UpdateLocationDto): Promise<Location> {
    const location = await this.findOne(locationId);
    const { description } = dto;
    if (description === undefined || description === location.description) {
      return location;
    }

    if (
      await this.locations.existsBy({
        description,
        locationId: Not(locationId),
      })
    ) {
      throw this.duplicate(description);
    }
    try {
      // deletedAt IS NULL: a location deleted since the check above stays
      // deleted, and the update answers 404.
      const result = await this.locations.update(
        { locationId, deletedAt: IsNull() },
        { description },
      );
      if (!result.affected) throw this.notFound(locationId);
    } catch (error) {
      throw this.mapDatabaseError(error, description);
    }
    return { locationId, description };
  }

  /**
   * Soft delete: sets deletedAt and keeps the row. Refused (409) while an
   * asset that is not deleted is at the location. The check is part of the
   * UPDATE, so no asset can be put there in between.
   */
  async remove(locationId: number): Promise<void> {
    // softDelete() adds "deletedAt IS NULL" for the location itself.
    const result = await this.locations
      .createQueryBuilder()
      .softDelete()
      .where('"locationId" = :locationId', { locationId })
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM "assets" WHERE "assets"."holderType" = :holderType AND "assets"."holderId" = :locationId AND "assets"."deletedAt" IS NULL)',
        { holderType: HolderType.Location },
      )
      .execute();
    if (result.affected) return;

    // Nothing was deleted: the location is not there (404), or holds assets.
    const location = await this.findOne(locationId);
    const held = await this.assets.count({
      where: { holderType: HolderType.Location, holderId: locationId },
    });
    throw new ConflictException(
      held > 0
        ? `Location ${location.description} has ${plural(held, 'asset')}. ` +
            `Move ${itOrThem(held)} to another location or an employee, or delete ${itOrThem(held)}, first.`
        : // The last one was moved or deleted in the meantime.
          `Location ${location.description} had an asset. Try again.`,
    );
  }

  private notFound(locationId: number): NotFoundException {
    return new NotFoundException(`Location ${locationId} not found`);
  }

  private duplicate(description: string): ConflictException {
    return new ConflictException(`Location ${description} already exists`);
  }

  private mapDatabaseError(error: unknown, description: string): unknown {
    return isUniqueViolation(error) ? this.duplicate(description) : error;
  }
}
