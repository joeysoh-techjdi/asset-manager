import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { Asset } from '../assets/entities/asset.entity.js';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../common/sqlite-errors.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { Category } from './entities/category.entity.js';

/** Added on first start so the UI's category drop-down is not empty. */
export const DEFAULT_CATEGORIES: readonly Category[] = [
  { code: 'LAP', name: 'Laptop' },
  { code: 'DSK', name: 'Desktop' },
  { code: 'MON', name: 'Monitor' },
  { code: 'PHN', name: 'Phone' },
  { code: 'PRN', name: 'Printer' },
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

  /** Inserts the default categories, but only when the table is empty. */
  async seedDefaults(): Promise<void> {
    if ((await this.categories.count()) > 0) return;
    await this.categories.insert(
      DEFAULT_CATEGORIES.map(({ code, name }) => ({ code, name })),
    );
    this.logger.log(`Added ${DEFAULT_CATEGORIES.length} default categories`);
  }

  async create(dto: CreateCategoryDto): Promise<Category> {
    const { code, name } = dto;
    const existing = await this.categories.findOneBy([{ code }, { name }]);
    if (existing) {
      throw new ConflictException(
        existing.code === code
          ? `Category code ${code} already exists`
          : `Category name ${name} already exists`,
      );
    }
    // insert(), not save(): the primary key is not generated, so save() would
    // silently overwrite an existing category with the same code.
    try {
      await this.categories.insert({ code, name });
    } catch (error) {
      throw this.mapDatabaseError(error);
    }
    return { code, name };
  }

  findAll(): Promise<Category[]> {
    return this.categories.find({ order: { name: 'ASC' } });
  }

  async findOne(code: string): Promise<Category> {
    const normalized = code.trim().toUpperCase();
    const category = await this.categories.findOneBy({ code: normalized });
    if (!category) {
      throw new NotFoundException(`Category ${normalized} not found`);
    }
    return category;
  }

  async update(code: string, dto: UpdateCategoryDto): Promise<Category> {
    const category = await this.findOne(code);
    const { name } = dto;
    if (name === undefined || name === category.name) return category;

    if (await this.categories.existsBy({ name, code: Not(category.code) })) {
      throw new ConflictException(`Category name ${name} already exists`);
    }
    try {
      const result = await this.categories.update(
        { code: category.code },
        { name },
      );
      if (!result.affected) {
        throw new NotFoundException(`Category ${category.code} not found`);
      }
    } catch (error) {
      throw this.mapDatabaseError(error);
    }
    return { code: category.code, name };
  }

  async remove(code: string): Promise<void> {
    const category = await this.findOne(code);
    const where = { categoryCode: category.code };
    // Soft-deleted assets keep their category (the foreign key still points at
    // it), so they block the delete too.
    const total = await this.assets.count({ where, withDeleted: true });
    if (total > 0) {
      const active = await this.assets.count({ where });
      const deleted = total - active;
      const parts = [
        active > 0 && plural(active, 'asset'),
        deleted > 0 && plural(deleted, 'deleted asset'),
      ].filter(Boolean);
      throw new ConflictException(
        `Category ${category.code} is used by ${parts.join(' and ')}`,
      );
    }
    try {
      await this.categories.delete({ code: category.code });
    } catch (error) {
      throw this.mapDatabaseError(error);
    }
  }

  private mapDatabaseError(error: unknown): unknown {
    if (isUniqueViolation(error)) {
      return new ConflictException('Category code or name already exists');
    }
    if (isForeignKeyViolation(error)) {
      return new ConflictException('Category is still used by assets');
    }
    return error;
  }
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
