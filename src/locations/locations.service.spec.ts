import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull, Not, QueryFailedError } from 'typeorm';
import { vi } from 'vitest';
import { Asset } from '../assets/entities/asset.entity.js';
import { Location } from './entities/location.entity.js';
import { LocationsService } from './locations.service.js';

const floor2: Location = { locationId: 1, description: 'HQ Floor 2' };

describe('LocationsService', () => {
  /** remove() runs createQueryBuilder().softDelete().where().andWhere().execute(). */
  const softDeleteQuery = {
    softDelete: vi.fn(),
    where: vi.fn(),
    andWhere: vi.fn(),
    execute: vi.fn(),
  };
  const locationRepo = {
    insert: vi.fn(),
    find: vi.fn(),
    findOneBy: vi.fn(),
    existsBy: vi.fn(),
    update: vi.fn(),
    createQueryBuilder: vi.fn(),
    delete: vi.fn(),
  };
  const assetRepo = { count: vi.fn() };
  let service: LocationsService;

  beforeEach(async () => {
    vi.resetAllMocks();
    locationRepo.createQueryBuilder.mockReturnValue(softDeleteQuery);
    softDeleteQuery.softDelete.mockReturnValue(softDeleteQuery);
    softDeleteQuery.where.mockReturnValue(softDeleteQuery);
    softDeleteQuery.andWhere.mockReturnValue(softDeleteQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        LocationsService,
        { provide: getRepositoryToken(Location), useValue: locationRepo },
        { provide: getRepositoryToken(Asset), useValue: assetRepo },
      ],
    }).compile();
    service = moduleRef.get(LocationsService);
  });

  describe('create', () => {
    it('inserts and returns the location with its generated ID', async () => {
      locationRepo.existsBy.mockResolvedValue(false);
      locationRepo.insert.mockResolvedValue({
        identifiers: [{ locationId: 3 }],
      });

      await expect(
        service.create({ description: 'Server Room' }),
      ).resolves.toEqual({ locationId: 3, description: 'Server Room' });
      expect(locationRepo.existsBy).toHaveBeenCalledWith({
        description: 'Server Room',
      });
    });

    it('rejects a duplicate description with 409', async () => {
      locationRepo.existsBy.mockResolvedValue(true);

      await expect(
        service.create({ description: 'HQ Floor 2' }),
      ).rejects.toThrow(
        new ConflictException('Location HQ Floor 2 already exists'),
      );
      expect(locationRepo.insert).not.toHaveBeenCalled();
    });

    it('maps a unique violation from a race to 409', async () => {
      locationRepo.existsBy.mockResolvedValue(false);
      locationRepo.insert.mockRejectedValue(
        new QueryFailedError('INSERT', [], {
          code: 'SQLITE_CONSTRAINT_UNIQUE',
        } as unknown as Error),
      );

      await expect(
        service.create({ description: 'HQ Floor 2' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  it('lists by description', async () => {
    locationRepo.find.mockResolvedValue([]);
    await service.findAll();
    expect(locationRepo.find).toHaveBeenCalledWith({
      order: { description: 'ASC' },
    });
  });

  describe('update', () => {
    it('changes the description of a location that is not deleted', async () => {
      locationRepo.findOneBy.mockResolvedValue(floor2);
      locationRepo.existsBy.mockResolvedValue(false);
      locationRepo.update.mockResolvedValue({ affected: 1 });

      await expect(
        service.update(1, { description: 'HQ Floor 2, Room 214' }),
      ).resolves.toEqual({
        locationId: 1,
        description: 'HQ Floor 2, Room 214',
      });
      expect(locationRepo.existsBy).toHaveBeenCalledWith({
        description: 'HQ Floor 2, Room 214',
        locationId: Not(1),
      });
      expect(locationRepo.update).toHaveBeenCalledWith(
        { locationId: 1, deletedAt: IsNull() },
        { description: 'HQ Floor 2, Room 214' },
      );
    });

    it('rejects a description another location has with 409', async () => {
      locationRepo.findOneBy.mockResolvedValue(floor2);
      locationRepo.existsBy.mockResolvedValue(true);

      await expect(
        service.update(1, { description: 'Reception' }),
      ).rejects.toThrow(
        new ConflictException('Location Reception already exists'),
      );
      expect(locationRepo.update).not.toHaveBeenCalled();
    });

    it('throws 404 for a missing ID', async () => {
      locationRepo.findOneBy.mockResolvedValue(null);

      await expect(service.update(99, { description: 'X' })).rejects.toThrow(
        new NotFoundException('Location 99 not found'),
      );
    });
  });

  describe('remove', () => {
    it('soft-deletes, in one statement guarded against assets there', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 1 });

      await expect(service.remove(1)).resolves.toBeUndefined();
      expect(softDeleteQuery.softDelete).toHaveBeenCalled();
      expect(softDeleteQuery.where).toHaveBeenCalledWith(
        '"locationId" = :locationId',
        { locationId: 1 },
      );
      const [guard, params] = softDeleteQuery.andWhere.mock.calls[0] as [
        string,
        object,
      ];
      expect(guard).toMatch(/^NOT EXISTS \(SELECT 1 FROM "assets" WHERE /);
      expect(guard).toContain('"assets"."holderType" = :holderType');
      expect(guard).toContain('"assets"."holderId" = :locationId');
      expect(guard).toContain('"assets"."deletedAt" IS NULL');
      expect(params).toEqual({ holderType: 'location' });
      expect(locationRepo.delete).not.toHaveBeenCalled();
    });

    it('rejects a location that holds assets with 409, saying how many', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      locationRepo.findOneBy.mockResolvedValue(floor2);
      assetRepo.count.mockResolvedValueOnce(3).mockResolvedValueOnce(1);

      await expect(service.remove(1)).rejects.toThrow(
        new ConflictException(
          'Location HQ Floor 2 has 3 assets. Move them to another location or an employee, or delete them, first.',
        ),
      );
      await expect(service.remove(1)).rejects.toThrow(
        new ConflictException(
          'Location HQ Floor 2 has 1 asset. Move it to another location or an employee, or delete it, first.',
        ),
      );
      // Deleted assets do not count: no withDeleted.
      expect(assetRepo.count).toHaveBeenCalledWith({
        where: { holderType: 'location', holderId: 1 },
      });
    });

    it('answers 409 when the last asset was moved in the meantime', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      locationRepo.findOneBy.mockResolvedValue(floor2);
      assetRepo.count.mockResolvedValue(0);

      await expect(service.remove(1)).rejects.toThrow(
        new ConflictException('Location HQ Floor 2 had an asset. Try again.'),
      );
    });

    it('throws 404 for a missing or already deleted ID', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      locationRepo.findOneBy.mockResolvedValue(null);

      await expect(service.remove(99)).rejects.toThrow(
        new NotFoundException('Location 99 not found'),
      );
      expect(assetRepo.count).not.toHaveBeenCalled();
    });
  });
});
