import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { vi } from 'vitest';
import { Asset } from '../assets/entities/asset.entity.js';
import { CategoriesService, DEFAULT_CATEGORIES } from './categories.service.js';
import { Category } from './entities/category.entity.js';

describe('CategoriesService', () => {
  const categoryRepo = {
    count: vi.fn(),
    insert: vi.fn(),
    find: vi.fn(),
    findOneBy: vi.fn(),
    existsBy: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const assetRepo = { count: vi.fn() };
  let service: CategoriesService;

  beforeEach(async () => {
    vi.resetAllMocks();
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
    it('inserts and returns the category', async () => {
      categoryRepo.findOneBy.mockResolvedValue(null);
      categoryRepo.insert.mockResolvedValue({});

      await expect(
        service.create({ code: 'TST', name: 'Test' }),
      ).resolves.toEqual({ code: 'TST', name: 'Test' });
      expect(categoryRepo.findOneBy).toHaveBeenCalledWith([
        { code: 'TST' },
        { name: 'Test' },
      ]);
      expect(categoryRepo.insert).toHaveBeenCalledWith({
        code: 'TST',
        name: 'Test',
      });
    });

    it('rejects a duplicate code with 409', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'TST', name: 'Other' });

      await expect(
        service.create({ code: 'TST', name: 'Test' }),
      ).rejects.toThrow(
        new ConflictException('Category code TST already exists'),
      );
      expect(categoryRepo.insert).not.toHaveBeenCalled();
    });

    it('rejects a duplicate name with 409', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'OTH', name: 'Test' });

      await expect(
        service.create({ code: 'TST', name: 'Test' }),
      ).rejects.toThrow(
        new ConflictException('Category name Test already exists'),
      );
      expect(categoryRepo.insert).not.toHaveBeenCalled();
    });

    it('maps a primary key violation from a race to 409', async () => {
      categoryRepo.findOneBy.mockResolvedValue(null);
      categoryRepo.insert.mockRejectedValue(
        new QueryFailedError('INSERT', [], {
          code: 'SQLITE_CONSTRAINT_PRIMARYKEY',
        } as unknown as Error),
      );

      await expect(
        service.create({ code: 'TST', name: 'Test' }),
      ).rejects.toBeInstanceOf(ConflictException);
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
    it('looks up the code in uppercase', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'LAP', name: 'Laptop' });

      await expect(service.findOne('lap')).resolves.toEqual({
        code: 'LAP',
        name: 'Laptop',
      });
      expect(categoryRepo.findOneBy).toHaveBeenCalledWith({ code: 'LAP' });
    });

    it('throws 404 for a missing code', async () => {
      categoryRepo.findOneBy.mockResolvedValue(null);

      await expect(service.findOne('NOPE')).rejects.toThrow(
        new NotFoundException('Category NOPE not found'),
      );
    });
  });

  describe('update', () => {
    it('changes the name', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'TST', name: 'Test' });
      categoryRepo.existsBy.mockResolvedValue(false);
      categoryRepo.update.mockResolvedValue({ affected: 1 });

      await expect(service.update('TST', { name: 'Renamed' })).resolves.toEqual(
        { code: 'TST', name: 'Renamed' },
      );
      expect(categoryRepo.update).toHaveBeenCalledWith(
        { code: 'TST' },
        { name: 'Renamed' },
      );
    });

    it('rejects a name already used by another category with 409', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'TST', name: 'Test' });
      categoryRepo.existsBy.mockResolvedValue(true);

      await expect(service.update('TST', { name: 'Laptop' })).rejects.toThrow(
        new ConflictException('Category name Laptop already exists'),
      );
      expect(categoryRepo.update).not.toHaveBeenCalled();
    });

    it('throws 404 for a missing code', async () => {
      categoryRepo.findOneBy.mockResolvedValue(null);

      await expect(
        service.update('NOPE', { name: 'X' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('remove', () => {
    /** assetRepo.count: active + deleted with `withDeleted`, active without. */
    const assetCounts = (active: number, deleted: number) =>
      assetRepo.count.mockImplementation((options: { withDeleted?: boolean }) =>
        Promise.resolve(options.withDeleted ? active + deleted : active),
      );

    it('rejects a category used by assets with 409', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'LAP', name: 'Laptop' });
      assetCounts(2, 0);

      await expect(service.remove('LAP')).rejects.toThrow(
        new ConflictException('Category LAP is used by 2 assets'),
      );
      expect(categoryRepo.delete).not.toHaveBeenCalled();
    });

    it('rejects a category used only by soft-deleted assets with 409', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'LAP', name: 'Laptop' });
      assetCounts(0, 1);

      await expect(service.remove('LAP')).rejects.toThrow(
        new ConflictException('Category LAP is used by 1 deleted asset'),
      );
      expect(categoryRepo.delete).not.toHaveBeenCalled();
    });

    it('counts both kinds in the message', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'LAP', name: 'Laptop' });
      assetCounts(1, 3);

      await expect(service.remove('LAP')).rejects.toThrow(
        new ConflictException(
          'Category LAP is used by 1 asset and 3 deleted assets',
        ),
      );
    });

    it('deletes a category no asset has ever used', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'TST', name: 'Test' });
      assetCounts(0, 0);
      categoryRepo.delete.mockResolvedValue({ affected: 1 });

      await expect(service.remove('tst')).resolves.toBeUndefined();
      expect(assetRepo.count).toHaveBeenCalledWith({
        where: { categoryCode: 'TST' },
        withDeleted: true,
      });
      expect(categoryRepo.delete).toHaveBeenCalledWith({ code: 'TST' });
    });

    it('maps a foreign key violation from a race to 409', async () => {
      categoryRepo.findOneBy.mockResolvedValue({ code: 'TST', name: 'Test' });
      assetCounts(0, 0);
      categoryRepo.delete.mockRejectedValue(
        new QueryFailedError('DELETE', [], {
          code: 'SQLITE_CONSTRAINT_FOREIGNKEY',
        } as unknown as Error),
      );

      await expect(service.remove('TST')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('default categories', () => {
    it('are inserted when the table is empty', async () => {
      categoryRepo.count.mockResolvedValue(0);

      await service.onApplicationBootstrap();
      expect(categoryRepo.insert).toHaveBeenCalledWith(DEFAULT_CATEGORIES);
      expect(DEFAULT_CATEGORIES.map((c) => c.code)).toEqual([
        'LAP',
        'DSK',
        'MON',
        'PHN',
        'PRN',
      ]);
    });

    it('are not inserted when the table already has rows', async () => {
      categoryRepo.count.mockResolvedValue(3);

      await service.onApplicationBootstrap();
      expect(categoryRepo.insert).not.toHaveBeenCalled();
    });
  });
});
