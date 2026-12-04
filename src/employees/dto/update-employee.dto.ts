import { PartialType } from '@nestjs/swagger';
import { CreateEmployeeDto } from './create-employee.dto.js';

/**
 * Only the name can be changed; sending `employeeId` is rejected with 400.
 * `skipNullProperties: false` keeps `null` out: `{ "name": null }` is a 400.
 */
export class UpdateEmployeeDto extends PartialType(CreateEmployeeDto, {
  skipNullProperties: false,
}) {}
