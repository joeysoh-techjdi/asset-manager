import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Asset, HolderType } from '../assets/entities/asset.entity.js';
import { itOrThem, plural } from '../common/plural.js';
import { CreateEmployeeDto } from './dto/create-employee.dto.js';
import { UpdateEmployeeDto } from './dto/update-employee.dto.js';
import { Employee } from './entities/employee.entity.js';

@Injectable()
export class EmployeesService {
  constructor(
    @InjectRepository(Employee)
    private readonly employees: Repository<Employee>,
    @InjectRepository(Asset)
    private readonly assets: Repository<Asset>,
  ) {}

  async create(dto: CreateEmployeeDto): Promise<Employee> {
    const { name } = dto;
    const result = await this.employees.insert({ name });
    const { employeeId } = result.identifiers[0] as Pick<
      Employee,
      'employeeId'
    >;
    return { employeeId, name };
  }

  /** The employees that are not deleted, by name, then by ID. */
  findAll(): Promise<Employee[]> {
    return this.employees.find({ order: { name: 'ASC', employeeId: 'ASC' } });
  }

  /** 404 for a deleted employee too. */
  async findOne(employeeId: number): Promise<Employee> {
    const employee = await this.employees.findOneBy({ employeeId });
    if (!employee) throw this.notFound(employeeId);
    return employee;
  }

  async update(employeeId: number, dto: UpdateEmployeeDto): Promise<Employee> {
    const employee = await this.findOne(employeeId);
    const { name } = dto;
    if (name === undefined || name === employee.name) return employee;

    // deletedAt IS NULL: an employee deleted since the check above stays
    // deleted, and the update answers 404.
    const result = await this.employees.update(
      { employeeId, deletedAt: IsNull() },
      { name },
    );
    if (!result.affected) throw this.notFound(employeeId);
    return { employeeId, name };
  }

  /**
   * Soft delete: sets deletedAt and keeps the row. Refused (409) while an
   * asset that is not deleted is on loan to the employee. The check is part
   * of the UPDATE, so no asset can be lent to the employee in between.
   */
  async remove(employeeId: number): Promise<void> {
    // softDelete() adds "deletedAt IS NULL" for the employee itself.
    const result = await this.employees
      .createQueryBuilder()
      .softDelete()
      .where('"employeeId" = :employeeId', { employeeId })
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM "assets" WHERE "assets"."holderType" = :holderType AND "assets"."holderId" = :employeeId AND "assets"."deletedAt" IS NULL)',
        { holderType: HolderType.Employee },
      )
      .execute();
    if (result.affected) return;

    // Nothing was deleted: the employee is not there (404), or holds assets.
    const employee = await this.findOne(employeeId);
    const onLoan = await this.assets.count({
      where: { holderType: HolderType.Employee, holderId: employeeId },
    });
    throw new ConflictException(
      onLoan > 0
        ? `Employee ${employee.name} has ${plural(onLoan, 'asset')} on loan. ` +
            `Move ${itOrThem(onLoan)} to a location or another employee, or delete ${itOrThem(onLoan)}, first.`
        : // The last one was moved or deleted in the meantime.
          `Employee ${employee.name} had an asset on loan. Try again.`,
    );
  }

  private notFound(employeeId: number): NotFoundException {
    return new NotFoundException(`Employee ${employeeId} not found`);
  }
}
