import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull } from 'typeorm';
import { vi } from 'vitest';
import { Asset } from '../assets/entities/asset.entity.js';
import { EmployeesService } from './employees.service.js';
import { Employee } from './entities/employee.entity.js';

const aisha: Employee = { employeeId: 1, name: 'Aisha Rahman' };

describe('EmployeesService', () => {
  /** remove() runs createQueryBuilder().softDelete().where().andWhere().execute(). */
  const softDeleteQuery = {
    softDelete: vi.fn(),
    where: vi.fn(),
    andWhere: vi.fn(),
    execute: vi.fn(),
  };
  const employeeRepo = {
    insert: vi.fn(),
    find: vi.fn(),
    findOneBy: vi.fn(),
    update: vi.fn(),
    createQueryBuilder: vi.fn(),
    delete: vi.fn(),
  };
  const assetRepo = { count: vi.fn() };
  let service: EmployeesService;

  beforeEach(async () => {
    vi.resetAllMocks();
    employeeRepo.createQueryBuilder.mockReturnValue(softDeleteQuery);
    softDeleteQuery.softDelete.mockReturnValue(softDeleteQuery);
    softDeleteQuery.where.mockReturnValue(softDeleteQuery);
    softDeleteQuery.andWhere.mockReturnValue(softDeleteQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        EmployeesService,
        { provide: getRepositoryToken(Employee), useValue: employeeRepo },
        { provide: getRepositoryToken(Asset), useValue: assetRepo },
      ],
    }).compile();
    service = moduleRef.get(EmployeesService);
  });

  it('creates an employee and returns its generated ID', async () => {
    employeeRepo.insert.mockResolvedValue({ identifiers: [{ employeeId: 4 }] });

    await expect(service.create({ name: 'Daniel Tan' })).resolves.toEqual({
      employeeId: 4,
      name: 'Daniel Tan',
    });
    expect(employeeRepo.insert).toHaveBeenCalledWith({ name: 'Daniel Tan' });
  });

  it('lists by name, then by ID for people with the same name', async () => {
    employeeRepo.find.mockResolvedValue([]);
    await service.findAll();
    expect(employeeRepo.find).toHaveBeenCalledWith({
      order: { name: 'ASC', employeeId: 'ASC' },
    });
  });

  it('throws 404 for a missing ID', async () => {
    employeeRepo.findOneBy.mockResolvedValue(null);

    await expect(service.findOne(99)).rejects.toThrow(
      new NotFoundException('Employee 99 not found'),
    );
  });

  describe('update', () => {
    it('renames an employee that is not deleted', async () => {
      employeeRepo.findOneBy.mockResolvedValue(aisha);
      employeeRepo.update.mockResolvedValue({ affected: 1 });

      await expect(
        service.update(1, { name: 'Aisha Rahman-Lee' }),
      ).resolves.toEqual({ employeeId: 1, name: 'Aisha Rahman-Lee' });
      expect(employeeRepo.update).toHaveBeenCalledWith(
        { employeeId: 1, deletedAt: IsNull() },
        { name: 'Aisha Rahman-Lee' },
      );
    });

    it('writes nothing when the name is unchanged', async () => {
      employeeRepo.findOneBy.mockResolvedValue(aisha);

      await expect(
        service.update(1, { name: 'Aisha Rahman' }),
      ).resolves.toEqual(aisha);
      expect(employeeRepo.update).not.toHaveBeenCalled();
    });

    it('throws 404 when the employee is deleted between the check and the update', async () => {
      employeeRepo.findOneBy.mockResolvedValue(aisha);
      employeeRepo.update.mockResolvedValue({ affected: 0 });

      await expect(service.update(1, { name: 'X' })).rejects.toThrow(
        new NotFoundException('Employee 1 not found'),
      );
    });
  });

  describe('remove', () => {
    it('soft-deletes, in one statement guarded against assets on loan', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 1 });

      await expect(service.remove(1)).resolves.toBeUndefined();
      expect(softDeleteQuery.softDelete).toHaveBeenCalled();
      expect(softDeleteQuery.where).toHaveBeenCalledWith(
        '"employeeId" = :employeeId',
        { employeeId: 1 },
      );
      const [guard, params] = softDeleteQuery.andWhere.mock.calls[0] as [
        string,
        object,
      ];
      expect(guard).toMatch(/^NOT EXISTS \(SELECT 1 FROM "assets" WHERE /);
      expect(guard).toContain('"assets"."holderType" = :holderType');
      expect(guard).toContain('"assets"."holderId" = :employeeId');
      expect(guard).toContain('"assets"."deletedAt" IS NULL');
      expect(params).toEqual({ holderType: 'employee' });
      expect(employeeRepo.delete).not.toHaveBeenCalled();
    });

    it('rejects an employee with assets on loan with 409, saying how many', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      employeeRepo.findOneBy.mockResolvedValue(aisha);
      assetRepo.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);

      await expect(service.remove(1)).rejects.toThrow(
        new ConflictException(
          'Employee Aisha Rahman has 2 assets on loan. Move them to a location or another employee, or delete them, first.',
        ),
      );
      await expect(service.remove(1)).rejects.toThrow(
        new ConflictException(
          'Employee Aisha Rahman has 1 asset on loan. Move it to a location or another employee, or delete it, first.',
        ),
      );
      // Deleted assets do not count: no withDeleted.
      expect(assetRepo.count).toHaveBeenCalledWith({
        where: { holderType: 'employee', holderId: 1 },
      });
    });

    it('answers 409 when the last asset was moved in the meantime', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      employeeRepo.findOneBy.mockResolvedValue(aisha);
      assetRepo.count.mockResolvedValue(0);

      await expect(service.remove(1)).rejects.toThrow(
        new ConflictException(
          'Employee Aisha Rahman had an asset on loan. Try again.',
        ),
      );
    });

    it('throws 404 for a missing or already deleted ID', async () => {
      softDeleteQuery.execute.mockResolvedValue({ affected: 0 });
      employeeRepo.findOneBy.mockResolvedValue(null);

      await expect(service.remove(99)).rejects.toThrow(
        new NotFoundException('Employee 99 not found'),
      );
      expect(assetRepo.count).not.toHaveBeenCalled();
    });
  });
});
