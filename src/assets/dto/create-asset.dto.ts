import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { HolderType } from '../entities/asset.entity.js';

/** `assetId`, `category` and `holderName` are deliberately not accepted. */
export class CreateAssetDto {
  /** @example 'SN-001' */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  serialNumber: string;

  /**
   * ID of a category that is not deleted.
   * @example 1
   */
  @IsInt()
  @Min(1)
  categoryId: number;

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

  /**
   * What holds the asset: `location` (where it is) or `employee` (who it is
   * on loan to).
   * @example 'location'
   */
  @IsEnum(HolderType)
  holderType: HolderType;

  /**
   * The `locationId` or `employeeId`, as `holderType` says, of a location or
   * employee that is not deleted.
   * @example 1
   */
  @IsInt()
  @Min(1)
  holderId: number;
}
