import { PartialType } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';
import { CreateAssetDto } from './create-asset.dto.js';

/**
 * Every asset field is optional, but `holderType` and `holderId` go together:
 * send both to move the asset, or neither (AssetsService checks this).
 * `skipNullProperties: false` keeps `null` out of the required columns (400
 * instead of a database error); `description` still accepts `null` because it
 * carries its own `@IsOptional()`.
 */
export class UpdateAssetDto extends PartialType(CreateAssetDto, {
  skipNullProperties: false,
}) {
  /**
   * Required. The `version` of the asset as the client last read it. If the
   * asset has changed since, the update is rejected with 409.
   * @example 1
   */
  @IsInt()
  @Min(1)
  version: number;
}
