import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';

/** What `GET /api/assets` can sort by, besides the asset ID. */
export enum AssetSort {
  Brand = 'brand',
  /** The category's name. */
  Category = 'category',
}

export enum SortOrder {
  Asc = 'asc',
  Desc = 'desc',
}

/** The most assets one page of `GET /api/assets` can hold. */
export const MAX_PAGE_SIZE = 100;

/**
 * Query string of `GET /api/assets`. Every part is optional: with none, the
 * response holds every asset, by asset ID.
 */
export class ListAssetsQueryDto {
  /**
   * Sort by the brand, or by the category's name, ignoring case. Assets that
   * tie stay in asset ID order. Without it, the assets are in asset ID order.
   */
  @IsOptional()
  @IsEnum(AssetSort)
  sort?: AssetSort;

  /**
   * `asc` (A to Z, the default) or `desc` (Z to A). Without `sort`, it
   * orders by asset ID.
   */
  @IsOptional()
  @IsEnum(SortOrder)
  order?: SortOrder;

  /**
   * How many assets a page holds, 1 to 100. Without it, the response holds
   * every asset.
   * @example 10
   */
  @IsOptional()
  @Type(() => Number) // query values arrive as strings
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number;

  /**
   * Which page, counting from 1 (the default). Needs `pageSize`. A page past
   * the last one is empty; `X-Total-Count` still says how many assets there
   * are.
   * @example 1
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}
