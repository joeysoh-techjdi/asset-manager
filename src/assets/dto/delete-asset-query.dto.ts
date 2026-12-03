import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

/** Query string of `DELETE /api/assets/:assetId?version=N`. */
export class DeleteAssetQueryDto {
  /**
   * Required. The `version` of the asset as the client last read it. If the
   * asset has been updated since, the delete is rejected with 409.
   * @example 1
   */
  @Type(() => Number) // query values arrive as strings
  @IsInt()
  @Min(1)
  version: number;
}
