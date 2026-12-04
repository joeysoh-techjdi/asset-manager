import { PartialType } from '@nestjs/swagger';
import { CreateLocationDto } from './create-location.dto.js';

/**
 * Only the description can be changed; sending `locationId` is rejected with
 * 400. `skipNullProperties: false` keeps `null` out: `{ "description": null }`
 * is a 400.
 */
export class UpdateLocationDto extends PartialType(CreateLocationDto, {
  skipNullProperties: false,
}) {}
