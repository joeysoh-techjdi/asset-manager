import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsCategoryCode } from './is-category-code.decorator.js';

export class CreateCategoryDto {
  /**
   * 2–10 letters or digits. Lowercase input is converted to uppercase. Cannot be changed later.
   * @example 'LAP'
   */
  @IsCategoryCode()
  code: string;

  /** @example 'Laptop' */
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  name: string;
}
