import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../assets/entities/asset.entity.js';
import { EmployeesController } from './employees.controller.js';
import { EmployeesService } from './employees.service.js';
import { Employee } from './entities/employee.entity.js';

@Module({
  // Asset is registered here for the "still holds assets" check on delete.
  imports: [TypeOrmModule.forFeature([Employee, Asset])],
  controllers: [EmployeesController],
  providers: [EmployeesService],
})
export class EmployeesModule {}
