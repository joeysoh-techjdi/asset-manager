import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull, Not, QueryFailedError } from 'typeorm';
import { vi } from 'vitest';
import { Asset } from '../assets/entities/asset.entity.js';
import {
  CategoriesService,
  DEFAULT_CATEGORY_NAMES,
} from './categories.service.js';
import { Category } from './entities/category.entity.js';

const laptop: Category = { categoryId: 1, name: 'Laptop' };

describe('CategoriesService', () => {
  /** remove() runs createQueryBuilder().softDelete().where().andWhere().execute(). */
  const softDeleteQuery = {
    softDelete: vi.fn(),
    where: vi.fn(),
    andWhere: vi.fn(),
    execute: vi.fn(),
  };
  const categoryRepo = {
    count: vi.fn(),
    insert: vi.fn(),
    find: vi.fn(),
    findOneBy: vi.fn(),
    existsBy: vi.fn(),
    update: vi.fn(),
    createQueryBuilder: vi.fn(),
  };
  const assetRepo = { count: vi.fn() };
  let service: CategoriesService;

  beforeEach(async () => {
    vi.resetAllMocks();
    categoryRepo.createQueryBuilder.mockReturnValue(softDeleteQuery);
    softDeleteQuery.softDelete.mockReturnValue(softDeleteQuery);
    softDeleteQuery.where.mockReturnValue(softDeleteQuery);
    softDeleteQuery.andWhere.mockReturnValue(softDeleteQuery);

    const moduleRef = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: getRepositoryToken(Category), useValue: categoryRepo },
        { provide: getRepositoryToken(Asset), useValue: assetRepo },
      ],
    }).compile();
    service = moduleRef.get(CategoriesService);
  });

  describe('create', () => {
    it('inserts and returns the category with its generated ID', async () => {
      categoryRepo.existsBy.mockResolvedValue(false);
      categoryRepo.insert.mockResolvedValue({
        identifiers: [{ categoryId: 7 }],
      });

      await expect(service.create({ name: 'Tablet' })).resolves.toEqual({
        categoryId: 7,
        name: 'Tablet',
      });
      // existsBy skips deleted categories, so a deleted one's name is free.
      expect(categoryRepo.existsBy).toHaveBeenCalledWith({ name: 'Tablet' });
      expect(categoryRepo.insert).toHaveBeenCalledWith({ name: 'Tablet' });
    });

    it('rejects a duplicate name with 409', async () => {
      categoryRepo.existsBy.mockResolvedValue(true);

      await expect(service.create({ name: 'Laptop' })).rejects.toThrow(
        new ConflictException('Category name Laptop already exists'),
      );
      expect(categoryRepo.insert).not.toHaveBeenCalled();
    });

    it('maps a unique violation from a race to 409', async () => {
      categoryRepo.existsBy.mockResolvedValue(false);
      categoryRepo.insert.mockRejectedValue(
        new QueryFailedError('INSERT', [], {
          code: 'SQLITE_CONSTRAINT_UNIQUE',
        } as unknown as Error),
      );

      await expect(service.create({ name: 'Tablet' })).rejects.toThrow(
        new ConflictException('Category name Tablet already exists'),
      );
    });
  });

  describe('findAll', () => {
    it('sorts by name', async () => {
      categoryRepo.find.mockResolvedValue([]);
      await service.findAll();
      expect(categoryRepo.find).toHaveBeenCalledWith({
        order: { name: 'ASC' },
      });
    });
  });

  describe('findOne', () => {
    it('finds the category by ID', async () => {
      categoryRepo.findOneBy.mockResolvedValue(laptop);

      await expect(service.findOne(1)).resolves.toEqual(laptop);
      expect(categoryRepo.findOneBy).toHaveBeenCalledWith({ categoryId: 1 });
    });

    it('throws 404 for a missing ID', async () => {
      categoryRepo.findOneBy.mockResolvedValue(null);

      await expect(service.findOne(99)).rejects.toThrow(
        new NotFoundException('Category 99 not found'),
      );
    });
  });

  describe('update', () => {
    it('changes the name of a category that is not deleted', async () => {
      categoryRepo.findOneBy.mockResolvedValue(laptop);
      categoryRepo.existsBy.mockResolvedValue(false);
      categoryRepo.update.mockResolvedValue({ affected: 1 });

      await expect(service.update(1, { name: 'Notebook' })).resolves.toEqual({
        categoryId: 1,
        name: 'Notebook',
      });
      expect(categoryRepo.existsBy).toHaveBeenCalledWith({
        name: 'Notebook',
        categoryId: Not(1),
      });
      expect(categoryRepo.update).toHaveBeenCalledWith(
        { categoryId: 1, deletedAt: IsNull() },
        { name: 'Notebook' },
      );
    });

    it('rejects a name already used by another category with 409', async () => {
      categoryRepo.findOneBy.mockResolvedValue(laptop);
      categoryRepo.existsBy.mockResolvedValue(true);

      await expect(service.update(1, { name: 'Desktop' })).rejects.toThrow(
        new ConflictException('Category name Desktop already exists'),
      );
      expect(categoryRepo.update).not.toHaveBeenCalled();
    });

    it('writes nothing when the name is unchanged or not sent', async () => {
      categoryRepo.findOneBy.mockResolvedValue(laptop);

      await expect(service.update(1, { name: 'Laptop' })).resolves.toEqual(
        laptop,
      );
      await expect(service.update(1, {})).resolves.toEqual(laptop);
      expect(categoryRepo.update).not.toHaveBeenCalled();
    });

    it('throws 404 for a missing ID', async () => {
      categoryRepo.findOneBy.mockResolvedValue(null);

      await expect(service.update(99, { name: 'X' })).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(categoryRepo.update).not.toHaveBeenCalled();
    });

    it('throws 404 when the category is deleted between the check and the update', async () => {
      categoryRepo.findOneBy.mockResolvedValue(laptop);
      categoryRepo.existsBy.mockResolvedValue(false);
      categoryRepo.update.mockResolvedValue({ affected: 0 });

      await expect(service.update(1, { name: 'Notebook' })).rejects.toThrow(
        new NotFoundException('Category 1 not found'),
      );
    });
  });

  describe('remove', () => {
    it('soft-deletes, in one statement guarded against assets in use', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 1 });

      await expect(service.remove(1)).resolves.toBeUndefined();
      expect(softDeleteQuery.softDelete).toHaveBeenCalled();
      expect(softDeleteQuery.where).toHaveBeenCalledWith(
        '"categoryId" = :categoryId',
        { categoryId: 1 },
      );
      const [guard] = softDeleteQuery.andWhere.mock.calls[0] as [string];
      expect(guard).toMatch(/^NOT EXISTS \(SELECT 1 FROM "assets" WHERE /);
      expect(guard).toContain('"assets"."categoryId" = :categoryId');
      expect(guard).toContain('"assets"."deletedAt" IS NULL');
      expect(categoryRepo.findOneBy).not.toHaveBeenCalled();
    });

    it('rejects a category used by assets with 409, saying how many', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      categoryRepo.findOneBy.mockResolvedValue(laptop);
      assetRepo.count.mockResolvedValue(2);

      await expect(service.remove(1)).rejects.toThrow(
        new ConflictException(
          'Category Laptop is used by 2 assets. Move them to another category or delete them first.',
        ),
      );
      // Deleted assets do not count: no withDeleted.
      expect(assetRepo.count).toHaveBeenCalledWith({
        where: { categoryId: 1 },
      });
    });

    it('says "1 asset" and "it" for one', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      categoryRepo.findOneBy.mockResolvedValue(laptop);
      assetRepo.count.mockResolvedValue(1);

      await expect(service.remove(1)).rejects.toThrow(
        new ConflictException(
          'Category Laptop is used by 1 asset. Move it to another category or delete it first.',
        ),
      );
    });

    it('answers 409 when its last asset was deleted in the meantime', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      categoryRepo.findOneBy.mockResolvedValue(laptop);
      assetRepo.count.mockResolvedValue(0);

      await expect(service.remove(1)).rejects.toThrow(
        new ConflictException('Category Laptop was in use. Try again.'),
      );
    });

    it('throws 404 for a missing or already deleted ID', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      categoryRepo.findOneBy.mockResolvedValue(null);

      await expect(service.remove(99)).rejects.toThrow(
        new NotFoundException('Category 99 not found'),
      );
      expect(assetRepo.count).not.toHaveBeenCalled();
    });
  });

  describe('default categories', () => {
    it('are inserted, in order, into a new database', async () => {
      categoryRepo.count.mockResolvedValue(0);

      await service.onApplicationBootstrap();
      expect(categoryRepo.count).toHaveBeenCalledWith({ withDeleted: true });
      expect(categoryRepo.insert).toHaveBeenCalledWith([
        { name: 'Laptop' },
        { name: 'Desktop' },
        { name: 'Monitor' },
        { name: 'Phone' },
        { name: 'Printer' },
      ]);
      expect(DEFAULT_CATEGORY_NAMES).toHaveLength(5);
    });

    it('are not inserted when the table has rows, deleted ones included', async () => {
      categoryRepo.count.mockResolvedValue(3);

      await service.onApplicationBootstrap();
      expect(categoryRepo.insert).not.toHaveBeenCalled();
    });
  });
});
