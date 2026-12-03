import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsCategoryCode } from '../../categories/dto/is-category-code.decorator.js';

/** `assetId` and `category` are deliberately not accepted. */
export class CreateAssetDto {
  /** @example 'SN-001' */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  serialNumber: string;

  /**
   * Code of an existing category. Lowercase input is converted to uppercase.
   * @example 'LAP'
   */
  @IsCategoryCode()
  categoryCode: string;

  /**
   * Optional. Send `null` to clear it.
   * @example 'Latitude 7440'
   */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  /** @example 'Dell' */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  brand: string;

  /** @example 'HQ Floor 2' */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  location: string;
}
