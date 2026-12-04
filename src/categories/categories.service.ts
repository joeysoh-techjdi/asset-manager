import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { Asset } from '../assets/entities/asset.entity.js';
import { itOrThem, plural } from '../common/plural.js';
import { isUniqueViolation } from '../common/sqlite-errors.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { Category } from './entities/category.entity.js';

/**
 * Added to a new database so the UI's category drop-down is not empty. They
 * are added in this order, so they get IDs 1 to 5.
 */
export const DEFAULT_CATEGORY_NAMES: readonly string[] = [
  'Laptop',
  'Desktop',
  'Monitor',
  'Phone',
  'Printer',
];

@Injectable()
export class CategoriesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CategoriesService.name);

  constructor(
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectRepository(Asset)
    private readonly assets: Repository<Asset>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.seedDefaults();
  }

  /**
   * Inserts the default categories, but only into a new database: deleted
   * categories count, so deleting every category does not bring them back.
   */
  async seedDefaults(): Promise<void> {
    if ((await this.categories.count({ withDeleted: true })) > 0) return;
    await this.categories.insert(
      DEFAULT_CATEGORY_NAMES.map((name) => ({ name })),
    );
    this.logger.log(
      `Added ${DEFAULT_CATEGORY_NAMES.length} default categories`,
    );
  }

  async create(dto: CreateCategoryDto): Promise<Category> {
    const { name } = dto;
    if (await this.categories.existsBy({ name })) {
      throw this.duplicateName(name);
    }
    let categoryId: number;
    try {
      const result = await this.categories.insert({ name });
      categoryId = (result.identifiers[0] as Pick<Category, 'categoryId'>)
        .categoryId;
    } catch (error) {
      throw this.mapDatabaseError(error, name);
    }
    return { categoryId, name };
  }

  /** The categories that are not deleted, by name. */
  findAll(): Promise<Category[]> {
    return this.categories.find({ order: { name: 'ASC' } });
  }

  /** 404 for a deleted category too. */
  async findOne(categoryId: number): Promise<Category> {
    const category = await this.categories.findOneBy({ categoryId });
    if (!category) throw this.notFound(categoryId);
    return category;
  }

  async update(categoryId: number, dto: UpdateCategoryDto): Promise<Category> {
    const category = await this.findOne(categoryId);
    const { name } = dto;
    if (name === undefined || name === category.name) return category;

    if (await this.categories.existsBy({ name, categoryId: Not(categoryId) })) {
      throw this.duplicateName(name);
    }
    try {
      // deletedAt IS NULL: a category deleted since the check above stays
      // deleted, and the update answers 404.
      const result = await this.categories.update(
        { categoryId, deletedAt: IsNull() },
        { name },
      );
      if (!result.affected) throw this.notFound(categoryId);
    } catch (error) {
      throw this.mapDatabaseError(error, name);
    }
    return { categoryId, name };
  }

  /**
   * Soft delete: sets deletedAt and keeps the row, so deleted assets still
   * point to it. Refused while an asset that is not deleted uses the
   * category. One guarded UPDATE does both the check and the delete, so an
   * asset cannot be added to the category between them.
   */
  async remove(categoryId: number): Promise<void> {
    // softDelete() adds "deletedAt IS NULL" for the category itself.
    const result = await this.categories
      .createQueryBuilder()
      .softDelete()
      .where('"categoryId" = :categoryId', { categoryId })
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM "assets" WHERE "assets"."categoryId" = :categoryId AND "assets"."deletedAt" IS NULL)',
      )
      .execute();
    if (result.affected) return;

    // Nothing was deleted: the category is not there (404), or it is in use.
    const category = await this.findOne(categoryId);
    const inUse = await this.assets.count({ where: { categoryId } });
    throw new ConflictException(
      inUse > 0
        ? `Category ${category.name} is used by ${plural(inUse, 'asset')}. ` +
            `Move ${itOrThem(inUse)} to another category or delete ${itOrThem(inUse)} first.`
        : // Its last asset was deleted in the meantime.
          `Category ${category.name} was in use. Try again.`,
    );
  }

  private notFound(categoryId: number): NotFoundException {
    return new NotFoundException(`Category ${categoryId} not found`);
  }

  private duplicateName(name: string): ConflictException {
    return new ConflictException(`Category name ${name} already exists`);
  }

  private mapDatabaseError(error: unknown, name: string): unknown {
    return isUniqueViolation(error) ? this.duplicateName(name) : error;
  }
}
