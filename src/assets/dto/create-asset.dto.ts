import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { TrimToNull, TrimUpperCase } from '../../common/text.js';
import { HolderType } from '../entities/asset.entity.js';

/** `assetId`, `category` and `holderName` are deliberately not accepted. */
export class CreateAssetDto {
  /**
   * Trimmed and stored in upper case ("sn-001" is saved as "SN-001"). Unique
   * among assets that are not deleted.
   * @example 'SN-001'
   */
  @TrimUpperCase()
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
   * Optional and trimmed. Send `null` to clear it; a blank one clears it too.
   * @example 'Latitude 7440'
   */
  @TrimToNull()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  /**
   * Trimmed and stored in upper case ("Dell" is saved as "DELL").
   * @example 'DELL'
   */
  @TrimUpperCase()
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
