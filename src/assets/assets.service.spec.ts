import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull, QueryFailedError } from 'typeorm';
import { vi } from 'vitest';
import { Category } from '../categories/entities/category.entity.js';
import { AssetsService } from './assets.service.js';
import { CreateAssetDto } from './dto/create-asset.dto.js';
import { UpdateAssetDto } from './dto/update-asset.dto.js';
import { Asset } from './entities/asset.entity.js';

const laptop: Category = { code: 'LAP', name: 'Laptop' };
const monitor: Category = { code: 'MON', name: 'Monitor' };

function anAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    assetId: 1,
    serialNumber: 'SN-001',
    categoryCode: 'LAP',
    category: laptop,
    description: 'Latitude 7440',
    brand: 'Dell',
    location: 'HQ Floor 2',
    version: 1,
    createdAt: new Date('2026-12-02T09:00:00Z'),
    updatedAt: new Date('2026-12-02T09:00:00Z'),
    ...overrides,
  };
}

const createDto = {
  serialNumber: 'SN-001',
  categoryCode: 'LAP',
  description: 'Latitude 7440',
  brand: 'Dell',
  location: 'HQ Floor 2',
} satisfies CreateAssetDto;

/** The WHERE of the guarded UPDATE for asset 1 at the given version. */
const guard = (version: number) => ({
  assetId: 1,
  version,
  deletedAt: IsNull(),
});

describe('AssetsService', () => {
  const assetRepo = {
    existsBy: vi.fn(),
    insert: vi.fn(),
    find: vi.fn(),
    findOneBy: vi.fn(),
    update: vi.fn(),
    softDelete: vi.fn(),
    delete: vi.fn(),
  };
  const categoryRepo = { findOneBy: vi.fn() };
  let service: AssetsService;

  beforeEach(async () => {
    vi.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AssetsService,
        { provide: getRepositoryToken(Asset), useValue: assetRepo },
        { provide: getRepositoryToken(Category), useValue: categoryRepo },
      ],
    }).compile();
    service = moduleRef.get(AssetsService);
  });

  describe('create', () => {
    it('inserts and returns the asset with its category', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      categoryRepo.findOneBy.mockResolvedValue(laptop);
      assetRepo.insert.mockResolvedValue({ identifiers: [{ assetId: 1 }] });
      assetRepo.findOneBy.mockResolvedValue(anAsset());

      const created = await service.create(createDto);

      expect(created.category).toEqual(laptop);
      expect(created.version).toBe(1);
      expect(assetRepo.insert).toHaveBeenCalledWith({
        serialNumber: 'SN-001',
        categoryCode: 'LAP',
        description: 'Latitude 7440',
        brand: 'Dell',
        location: 'HQ Floor 2',
      });
      expect(assetRepo.findOneBy).toHaveBeenCalledWith({ assetId: 1 });
    });

    it('stores a missing description as null', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      categoryRepo.findOneBy.mockResolvedValue(laptop);
      assetRepo.insert.mockResolvedValue({ identifiers: [{ assetId: 1 }] });
      assetRepo.findOneBy.mockResolvedValue(anAsset({ description: null }));

      await service.create({ ...createDto, description: undefined });
      expect(assetRepo.insert).toHaveBeenCalledWith(
        expect.objectContaining({ description: null }),
      );
    });

    it('rejects a duplicate serial number with 409', async () => {
      assetRepo.existsBy.mockResolvedValue(true);

      await expect(service.create(createDto)).rejects.toThrow(
        new ConflictException('Serial number SN-001 already exists'),
      );
      expect(assetRepo.insert).not.toHaveBeenCalled();
    });

    it('rejects an unknown categoryCode with 400', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      categoryRepo.findOneBy.mockResolvedValue(null);

      await expect(
        service.create({ ...createDto, categoryCode: 'XYZ' }),
      ).rejects.toThrow(new BadRequestException('Category XYZ does not exist'));
      expect(assetRepo.insert).not.toHaveBeenCalled();
    });

    it('maps a unique violation from a race to 409', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      categoryRepo.findOneBy.mockResolvedValue(laptop);
      assetRepo.insert.mockRejectedValue(
        new QueryFailedError('INSERT', [], {
          code: 'SQLITE_CONSTRAINT_UNIQUE',
        } as unknown as Error),
      );

      await expect(service.create(createDto)).rejects.toThrow(
        new ConflictException('Serial number SN-001 already exists'),
      );
    });
  });

  describe('findAll', () => {
    it('sorts by assetId', async () => {
      assetRepo.find.mockResolvedValue([anAsset()]);
      await expect(service.findAll()).resolves.toHaveLength(1);
      expect(assetRepo.find).toHaveBeenCalledWith({
        order: { assetId: 'ASC' },
      });
    });
  });

  describe('findOne', () => {
    it('throws 404 for a missing ID', async () => {
      assetRepo.findOneBy.mockResolvedValue(null);

      await expect(service.findOne(99)).rejects.toThrow(
        new NotFoundException('Asset 99 not found'),
      );
    });
  });

  describe('update', () => {
    it('updates only the fields that were sent, guarded by the version', async () => {
      assetRepo.findOneBy
        .mockResolvedValueOnce(anAsset())
        .mockResolvedValueOnce(anAsset({ location: 'Warehouse', version: 2 }));
      assetRepo.update.mockResolvedValue({ affected: 1 });

      // DTO instances carry undeclared-but-unsent fields as undefined.
      const dto = {
        serialNumber: undefined,
        location: 'Warehouse',
        version: 1,
      } as UpdateAssetDto;
      const updated = await service.update(1, dto);

      // `version` itself is not in the SET: TypeORM adds version = version + 1.
      expect(assetRepo.update).toHaveBeenCalledWith(guard(1), {
        location: 'Warehouse',
      });
      expect(updated.location).toBe('Warehouse');
      expect(updated.brand).toBe('Dell');
      expect(updated.version).toBe(2);
    });

    it('rejects a stale version with 409 and does not update', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset({ version: 3 }));

      const error = await service
        .update(1, { location: 'Warehouse', version: 2 })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({
        statusCode: 409,
        currentVersion: 3,
        message: expect.stringContaining('you sent version 2'),
      });
      expect(assetRepo.update).not.toHaveBeenCalled();
    });

    it('rejects a stale version even when no fields change', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset({ version: 3 }));

      await expect(service.update(1, { version: 1 })).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('returns the asset unchanged when only the current version is sent', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset({ version: 3 }));

      await expect(service.update(1, { version: 3 })).resolves.toEqual(
        anAsset({ version: 3 }),
      );
      expect(assetRepo.update).not.toHaveBeenCalled();
    });

    it('answers 409 when another change lands between the check and the update', async () => {
      assetRepo.findOneBy
        .mockResolvedValueOnce(anAsset({ version: 1 }))
        .mockResolvedValueOnce(anAsset({ version: 2 }));
      assetRepo.update.mockResolvedValue({ affected: 0 });

      const error = await service
        .update(1, { location: 'Warehouse', version: 1 })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({
        currentVersion: 2,
      });
    });

    it('answers 404 when the asset is deleted between the check and the update', async () => {
      assetRepo.findOneBy
        .mockResolvedValueOnce(anAsset())
        .mockResolvedValueOnce(null);
      assetRepo.update.mockResolvedValue({ affected: 0 });

      await expect(
        service.update(1, { location: 'Warehouse', version: 1 }),
      ).rejects.toThrow(new NotFoundException('Asset 1 not found'));
    });

    it('rejects a serial number already used by another asset with 409', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset());
      assetRepo.existsBy.mockResolvedValue(true);

      await expect(
        service.update(1, { serialNumber: 'SN-002', version: 1 }),
      ).rejects.toThrow(
        new ConflictException('Serial number SN-002 already exists'),
      );
      expect(assetRepo.update).not.toHaveBeenCalled();
    });

    it('does not check for duplicates when the serial number is unchanged', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset());
      assetRepo.update.mockResolvedValue({ affected: 1 });

      await service.update(1, { serialNumber: 'SN-001', version: 1 });
      expect(assetRepo.existsBy).not.toHaveBeenCalled();
    });

    it('changes the category when a new categoryCode is sent', async () => {
      assetRepo.findOneBy
        .mockResolvedValueOnce(anAsset())
        .mockResolvedValueOnce(
          anAsset({ categoryCode: 'MON', category: monitor, version: 2 }),
        );
      categoryRepo.findOneBy.mockResolvedValue(monitor);
      assetRepo.update.mockResolvedValue({ affected: 1 });

      const updated = await service.update(1, {
        categoryCode: 'MON',
        version: 1,
      });

      expect(categoryRepo.findOneBy).toHaveBeenCalledWith({ code: 'MON' });
      expect(assetRepo.update).toHaveBeenCalledWith(guard(1), {
        categoryCode: 'MON',
      });
      expect(updated.category).toEqual(monitor);
    });

    it('rejects an unknown categoryCode with 400', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset());
      categoryRepo.findOneBy.mockResolvedValue(null);

      await expect(
        service.update(1, { categoryCode: 'XYZ', version: 1 }),
      ).rejects.toThrow(new BadRequestException('Category XYZ does not exist'));
      expect(assetRepo.update).not.toHaveBeenCalled();
    });

    it('can clear the description with null', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset());
      assetRepo.update.mockResolvedValue({ affected: 1 });

      await service.update(1, { description: null, version: 1 });
      expect(assetRepo.update).toHaveBeenCalledWith(guard(1), {
        description: null,
      });
    });

    it('throws 404 for a missing ID', async () => {
      assetRepo.findOneBy.mockResolvedValue(null);

      await expect(
        service.update(99, { location: 'Warehouse', version: 1 }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(assetRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('soft-deletes the asset, guarded by the version', async () => {
      assetRepo.softDelete.mockResolvedValue({ affected: 1 });

      await expect(service.remove(1, 3)).resolves.toBeUndefined();
      expect(assetRepo.softDelete).toHaveBeenCalledWith({
        assetId: 1,
        version: 3,
      });
      expect(assetRepo.delete).not.toHaveBeenCalled();
    });

    it('rejects a stale version with 409 saying the asset has been updated', async () => {
      assetRepo.softDelete.mockResolvedValue({ affected: 0 });
      assetRepo.findOneBy.mockResolvedValue(anAsset({ version: 4 }));

      const error = await service.remove(1, 3).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({
        statusCode: 409,
        currentVersion: 4,
        message:
          'Asset 1 has been updated by someone else: you sent version 3, ' +
          'but it is now at version 4. It was not deleted. ' +
          'Reload it and check it before deleting it.',
      });
    });

    it('throws 404 for a missing or already deleted ID', async () => {
      assetRepo.softDelete.mockResolvedValue({ affected: 0 });
      assetRepo.findOneBy.mockResolvedValue(null);

      await expect(service.remove(99, 1)).rejects.toThrow(
        new NotFoundException('Asset 99 not found'),
      );
    });
  });
});
