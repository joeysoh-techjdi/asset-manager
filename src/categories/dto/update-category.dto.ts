import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateCategoryDto } from './create-category.dto.js';

/**
 * Only the name can be changed; sending `code` is rejected with 400.
 * `skipNullProperties: false` makes fields optional without letting `null`
 * through, so `{ "name": null }` is a 400 rather than a database error.
 */
export class UpdateCategoryDto extends PartialType(
  OmitType(CreateCategoryDto, ['code'] as const),
  { skipNullProperties: false },
) {}
