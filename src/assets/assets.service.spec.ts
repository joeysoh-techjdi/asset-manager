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
import { Employee } from '../employees/entities/employee.entity.js';
import { Location } from '../locations/entities/location.entity.js';
import { AssetsService } from './assets.service.js';
import { CreateAssetDto } from './dto/create-asset.dto.js';
import { UpdateAssetDto } from './dto/update-asset.dto.js';
import { Asset, HolderType } from './entities/asset.entity.js';

const laptop: Category = { categoryId: 1, name: 'Laptop' };
const monitor: Category = { categoryId: 3, name: 'Monitor' };
const floor2 = { locationId: 2, description: 'HQ Floor 2' } satisfies Location;
const daniel = { employeeId: 7, name: 'Daniel Tan' } satisfies Employee;
const deleted = new Date('2026-12-03T09:00:00Z');

/** How the service looks a category up: deleted ones too, to name them. */
const categoryLookup = (categoryId: number) => ({
  select: { categoryId: true, name: true, deletedAt: true },
  where: { categoryId },
  withDeleted: true,
});

/** The same for a holder. */
const locationLookup = (locationId: number) => ({
  select: { locationId: true, description: true, deletedAt: true },
  where: { locationId },
  withDeleted: true,
});
const employeeLookup = (employeeId: number) => ({
  select: { employeeId: true, name: true, deletedAt: true },
  where: { employeeId },
  withDeleted: true,
});

function anAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    assetId: 1,
    serialNumber: 'SN-001',
    categoryId: 1,
    category: laptop,
    description: 'Latitude 7440',
    brand: 'Dell',
    holderType: HolderType.Location,
    holderId: 2,
    holderName: 'HQ Floor 2',
    version: 1,
    createdAt: new Date('2026-12-02T09:00:00Z'),
    updatedAt: new Date('2026-12-02T09:00:00Z'),
    ...overrides,
  };
}

const createDto = {
  serialNumber: 'SN-001',
  categoryId: 1,
  description: 'Latitude 7440',
  brand: 'Dell',
  holderType: HolderType.Location,
  holderId: 2,
} satisfies CreateAssetDto;

/** The SQL the guards use: a category, location or employee not deleted. */
const exists = (table: string) =>
  expect.stringContaining(`EXISTS (SELECT 1 FROM "${table}"`);

/** The WHERE of the guarded UPDATE for asset 1 at the given version. */
const guard = (version: number) => ({
  assetId: 1,
  version,
  deletedAt: IsNull(),
});

describe('AssetsService', () => {
  const assetRepo = {
    existsBy: vi.fn(),
    query: vi.fn(),
    createQueryBuilder: vi.fn(),
    find: vi.fn(),
    findOneBy: vi.fn(),
    softDelete: vi.fn(),
    delete: vi.fn(),
  };
  /** The UPDATE that update() builds: each step records what it was given. */
  const updateQuery = {
    update: vi.fn(),
    set: vi.fn(),
    where: vi.fn(),
    andWhere: vi.fn(),
    execute: vi.fn(),
  };
  const categoryRepo = { findOne: vi.fn() };
  const employeeRepo = { findOne: vi.fn() };
  const locationRepo = { findOne: vi.fn() };
  let service: AssetsService;

  beforeEach(async () => {
    vi.resetAllMocks();
    for (const step of ['update', 'set', 'where', 'andWhere'] as const) {
      updateQuery[step].mockReturnValue(updateQuery);
    }
    assetRepo.createQueryBuilder.mockReturnValue(updateQuery);
    // Every holder exists unless a test says otherwise.
    employeeRepo.findOne.mockResolvedValue(daniel);
    locationRepo.findOne.mockResolvedValue(floor2);
    const moduleRef = await Test.createTestingModule({
      providers: [
        AssetsService,
        { provide: getRepositoryToken(Asset), useValue: assetRepo },
        { provide: getRepositoryToken(Category), useValue: categoryRepo },
        { provide: getRepositoryToken(Employee), useValue: employeeRepo },
        { provide: getRepositoryToken(Location), useValue: locationRepo },
      ],
    }).compile();
    service = moduleRef.get(AssetsService);
  });

  describe('create', () => {
    /** The guarded INSERT inserts this asset, or nothing (`[]`). */
    const inserted = (...rows: { assetId: number }[]) =>
      assetRepo.query.mockResolvedValue(rows);
    const insertCall = () =>
      assetRepo.query.mock.calls[0] as [string, unknown[]];

    it('inserts while the category and holder exist, and returns the asset', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      inserted({ assetId: 1 });
      assetRepo.findOneBy.mockResolvedValue(anAsset());

      const created = await service.create(createDto);

      expect(created.category).toEqual(laptop);
      expect(created.version).toBe(1);
      const [sql, values] = insertCall();
      expect(sql).toMatch(/^INSERT INTO "assets" .* SELECT .* WHERE /s);
      expect(sql).toEqual(exists('categories'));
      expect(sql).toEqual(exists('locations'));
      expect(sql).not.toEqual(exists('employees'));
      // The six columns, then the category and holder for the guards.
      expect(values).toEqual([
        'SN-001',
        1,
        'Latitude 7440',
        'Dell',
        'location',
        2,
        1,
        2,
      ]);
      // The INSERT checks them: no lookup before it.
      expect(categoryRepo.findOne).not.toHaveBeenCalled();
      expect(locationRepo.findOne).not.toHaveBeenCalled();
      expect(assetRepo.findOneBy).toHaveBeenCalledWith({ assetId: 1 });
    });

    it('lends the asset to an employee, guarded by the employees table', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      inserted({ assetId: 1 });
      assetRepo.findOneBy.mockResolvedValue(anAsset());

      await service.create({
        ...createDto,
        holderType: HolderType.Employee,
        holderId: 7,
      });

      const [sql, values] = insertCall();
      expect(sql).toEqual(exists('employees'));
      expect(sql).not.toEqual(exists('locations'));
      expect(values.slice(4)).toEqual(['employee', 7, 1, 7]);
    });

    it('rejects an unknown location or employee with 400', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      inserted();
      categoryRepo.findOne.mockResolvedValue(laptop);
      locationRepo.findOne.mockResolvedValue(null);
      employeeRepo.findOne.mockResolvedValue(null);

      await expect(
        service.create({ ...createDto, holderId: 99 }),
      ).rejects.toThrow(new BadRequestException('Location 99 does not exist'));
      expect(locationRepo.findOne).toHaveBeenCalledWith(locationLookup(99));
      await expect(
        service.create({
          ...createDto,
          holderType: HolderType.Employee,
          holderId: 99,
        }),
      ).rejects.toThrow(new BadRequestException('Employee 99 does not exist'));
      expect(employeeRepo.findOne).toHaveBeenCalledWith(employeeLookup(99));
      expect(assetRepo.findOneBy).not.toHaveBeenCalled();
    });

    it('rejects a deleted location or employee with 400, naming it', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      inserted();
      categoryRepo.findOne.mockResolvedValue(laptop);
      locationRepo.findOne.mockResolvedValue({ ...floor2, deletedAt: deleted });
      employeeRepo.findOne.mockResolvedValue({ ...daniel, deletedAt: deleted });

      await expect(service.create(createDto)).rejects.toThrow(
        new BadRequestException('Location HQ Floor 2 has been deleted'),
      );
      await expect(
        service.create({
          ...createDto,
          holderType: HolderType.Employee,
          holderId: 7,
        }),
      ).rejects.toThrow(
        new BadRequestException('Employee Daniel Tan has been deleted'),
      );
    });

    it('stores a missing description as null', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      inserted({ assetId: 1 });
      assetRepo.findOneBy.mockResolvedValue(anAsset({ description: null }));

      await service.create({ ...createDto, description: undefined });
      expect(insertCall()[1][2]).toBeNull();
    });

    it('rejects a duplicate serial number with 409', async () => {
      assetRepo.existsBy.mockResolvedValue(true);

      await expect(service.create(createDto)).rejects.toThrow(
        new ConflictException('Serial number SN-001 already exists'),
      );
      expect(assetRepo.query).not.toHaveBeenCalled();
    });

    it('rejects an unknown categoryId with 400', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      inserted();
      categoryRepo.findOne.mockResolvedValue(null);

      await expect(
        service.create({ ...createDto, categoryId: 99 }),
      ).rejects.toThrow(new BadRequestException('Category 99 does not exist'));
      expect(categoryRepo.findOne).toHaveBeenCalledWith(categoryLookup(99));
    });

    it('rejects a deleted category with 400, naming it, before the holder', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      inserted();
      categoryRepo.findOne.mockResolvedValue({
        categoryId: 6,
        name: 'Keyboard',
        deletedAt: deleted,
      });

      await expect(
        service.create({ ...createDto, categoryId: 6 }),
      ).rejects.toThrow(
        new BadRequestException('Category Keyboard has been deleted'),
      );
      expect(locationRepo.findOne).not.toHaveBeenCalled();
    });

    it('answers 409, to try again, if nothing went in but both read fine', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      inserted();
      categoryRepo.findOne.mockResolvedValue(laptop);

      await expect(service.create(createDto)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('maps a unique violation from a race to 409', async () => {
      assetRepo.existsBy.mockResolvedValue(false);
      assetRepo.query.mockRejectedValue(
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
    /** The guarded UPDATE matches this many rows. */
    const updated = (affected: number) =>
      updateQuery.execute.mockResolvedValue({ affected });

    it('updates only the fields that were sent, guarded by the version', async () => {
      assetRepo.findOneBy
        .mockResolvedValueOnce(anAsset())
        .mockResolvedValueOnce(anAsset({ brand: 'HP', version: 2 }));
      updated(1);

      // DTO instances carry undeclared-but-unsent fields as undefined.
      const dto = {
        serialNumber: undefined,
        holderType: undefined,
        holderId: undefined,
        brand: 'HP',
        version: 1,
      } as UpdateAssetDto;
      const result = await service.update(1, dto);

      // `version` itself is not in the SET: TypeORM adds version = version + 1.
      expect(updateQuery.set).toHaveBeenCalledWith({ brand: 'HP' });
      expect(updateQuery.where).toHaveBeenCalledWith(guard(1));
      // Neither the category nor the holder changes: nothing more to guard.
      expect(updateQuery.andWhere).not.toHaveBeenCalled();
      expect(result.brand).toBe('HP');
      expect(result.serialNumber).toBe('SN-001');
      expect(result.version).toBe(2);
    });

    it('rejects a stale version with 409 and does not update', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset({ version: 3 }));

      const error = await service
        .update(1, { brand: 'HP', version: 2 })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({
        statusCode: 409,
        currentVersion: 3,
        message: expect.stringContaining('you sent version 2'),
      });
      expect(updateQuery.execute).not.toHaveBeenCalled();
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
      expect(updateQuery.execute).not.toHaveBeenCalled();
    });

    it('answers 409 when another change lands between the check and the update', async () => {
      assetRepo.findOneBy
        .mockResolvedValueOnce(anAsset({ version: 1 }))
        .mockResolvedValueOnce(anAsset({ version: 2 }));
      updated(0);

      const error = await service
        .update(1, { brand: 'HP', version: 1 })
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
      updated(0);

      await expect(
        service.update(1, { brand: 'HP', version: 1 }),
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
      expect(updateQuery.execute).not.toHaveBeenCalled();
    });

    it('does not check for duplicates when the serial number is unchanged', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset());
      updated(1);

      await service.update(1, { serialNumber: 'SN-001', version: 1 });
      expect(assetRepo.existsBy).not.toHaveBeenCalled();
    });

    it('changes the category while the new one exists', async () => {
      assetRepo.findOneBy
        .mockResolvedValueOnce(anAsset())
        .mockResolvedValueOnce(
          anAsset({ categoryId: 3, category: monitor, version: 2 }),
        );
      updated(1);

      const result = await service.update(1, {
        categoryId: 3,
        version: 1,
      });

      expect(updateQuery.set).toHaveBeenCalledWith({ categoryId: 3 });
      expect(updateQuery.andWhere).toHaveBeenCalledTimes(1);
      expect(updateQuery.andWhere).toHaveBeenCalledWith(exists('categories'), {
        newCategoryId: 3,
      });
      // The UPDATE checks it: no lookup before it.
      expect(categoryRepo.findOne).not.toHaveBeenCalled();
      expect(result.category).toEqual(monitor);
    });

    it('rejects an unknown or deleted categoryId with 400', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset());
      updated(0);
      categoryRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({
        categoryId: 6,
        name: 'Keyboard',
        deletedAt: deleted,
      });

      await expect(
        service.update(1, { categoryId: 99, version: 1 }),
      ).rejects.toThrow(new BadRequestException('Category 99 does not exist'));
      await expect(
        service.update(1, { categoryId: 6, version: 1 }),
      ).rejects.toThrow(
        new BadRequestException('Category Keyboard has been deleted'),
      );
      expect(categoryRepo.findOne).toHaveBeenCalledWith(categoryLookup(6));
    });

    it('moves the asset to another holder while it exists', async () => {
      assetRepo.findOneBy
        .mockResolvedValueOnce(anAsset())
        .mockResolvedValueOnce(
          anAsset({
            holderType: HolderType.Employee,
            holderId: 7,
            holderName: 'Daniel Tan',
            version: 2,
          }),
        );
      updated(1);

      const result = await service.update(1, {
        holderType: HolderType.Employee,
        holderId: 7,
        version: 1,
      });

      expect(updateQuery.set).toHaveBeenCalledWith({
        holderType: 'employee',
        holderId: 7,
      });
      expect(updateQuery.andWhere).toHaveBeenCalledTimes(1);
      expect(updateQuery.andWhere).toHaveBeenCalledWith(exists('employees'), {
        newHolderId: 7,
      });
      expect(employeeRepo.findOne).not.toHaveBeenCalled();
      expect(result.holderName).toBe('Daniel Tan');
    });

    it('rejects holderType without holderId, and the other way round, with 400', async () => {
      const message = 'Send holderType and holderId together, or neither';

      await expect(
        service.update(1, { holderType: HolderType.Employee, version: 1 }),
      ).rejects.toThrow(new BadRequestException(message));
      await expect(
        service.update(1, { holderId: 7, version: 1 }),
      ).rejects.toThrow(new BadRequestException(message));
      expect(assetRepo.findOneBy).not.toHaveBeenCalled();
      expect(updateQuery.execute).not.toHaveBeenCalled();
    });

    it('rejects a holder that is unknown or deleted with 400', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset());
      updated(0);
      employeeRepo.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...daniel, deletedAt: deleted });

      const move = { holderType: HolderType.Employee, version: 1 };
      await expect(
        service.update(1, { ...move, holderId: 99 }),
      ).rejects.toThrow(new BadRequestException('Employee 99 does not exist'));
      await expect(service.update(1, { ...move, holderId: 7 })).rejects.toThrow(
        new BadRequestException('Employee Daniel Tan has been deleted'),
      );
    });

    it('maps a foreign key violation from a race to 400', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset());
      updateQuery.execute.mockRejectedValue(
        new QueryFailedError('UPDATE', [], {
          code: 'SQLITE_CONSTRAINT_FOREIGNKEY',
        } as unknown as Error),
      );

      await expect(
        service.update(1, { categoryId: 3, version: 1 }),
      ).rejects.toThrow(new BadRequestException('Category 3 does not exist'));
    });

    it('can clear the description with null', async () => {
      assetRepo.findOneBy.mockResolvedValue(anAsset());
      updated(1);

      await service.update(1, { description: null, version: 1 });
      expect(updateQuery.set).toHaveBeenCalledWith({ description: null });
    });

    it('throws 404 for a missing ID', async () => {
      assetRepo.findOneBy.mockResolvedValue(null);

      await expect(
        service.update(99, { brand: 'HP', version: 1 }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(updateQuery.execute).not.toHaveBeenCalled();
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
