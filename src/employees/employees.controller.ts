import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CreateEmployeeDto } from './dto/create-employee.dto.js';
import { UpdateEmployeeDto } from './dto/update-employee.dto.js';
import { EmployeesService } from './employees.service.js';
import { Employee } from './entities/employee.entity.js';

@ApiTags('employees')
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService) {}

  @Post()
  @ApiCreatedResponse({ type: Employee, description: 'Employee created' })
  @ApiBadRequestResponse({ description: 'Invalid input' })
  create(@Body() dto: CreateEmployeeDto): Promise<Employee> {
    return this.employeesService.create(dto);
  }

  @Get()
  @ApiOkResponse({
    type: [Employee],
    description: 'The employees that are not deleted, by name',
  })
  findAll(): Promise<Employee[]> {
    return this.employeesService.findAll();
  }

  @Get(':employeeId')
  @ApiOkResponse({ type: Employee })
  @ApiBadRequestResponse({ description: 'ID is not a number' })
  @ApiNotFoundResponse({ description: 'Employee not found (or deleted)' })
  findOne(
    @Param('employeeId', ParseIntPipe) employeeId: number,
  ): Promise<Employee> {
    return this.employeesService.findOne(employeeId);
  }

  @Patch(':employeeId')
  @ApiOkResponse({ type: Employee, description: 'Employee renamed' })
  @ApiBadRequestResponse({
    description: 'Invalid input, including an attempt to change the ID',
  })
  @ApiNotFoundResponse({ description: 'Employee not found (or deleted)' })
  update(
    @Param('employeeId', ParseIntPipe) employeeId: number,
    @Body() dto: UpdateEmployeeDto,
  ): Promise<Employee> {
    return this.employeesService.update(employeeId, dto);
  }

  @Delete(':employeeId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description:
      'Employee deleted (soft delete: the row is kept, marked deleted)',
  })
  @ApiBadRequestResponse({ description: 'ID is not a number' })
  @ApiNotFoundResponse({
    description: 'Employee not found (or already deleted)',
  })
  @ApiConflictResponse({
    description:
      'An asset that is not deleted is on loan to the employee; nothing was deleted',
  })
  remove(@Param('employeeId', ParseIntPipe) employeeId: number): Promise<void> {
    return this.employeesService.remove(employeeId);
  }
}
