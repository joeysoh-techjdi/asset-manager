import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

export const CATEGORY_CODE_PATTERN = /^[A-Z0-9]{2,10}$/;

/**
 * A category code: trimmed and converted to uppercase, then checked to be
 * 2–10 uppercase letters or digits. Used by both the category and asset DTOs.
 */
export function IsCategoryCode(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim().toUpperCase() : value,
    ),
    Matches(CATEGORY_CODE_PATTERN, {
      message: '$property must be 2-10 letters or digits (for example LAP)',
    }),
  );
}
