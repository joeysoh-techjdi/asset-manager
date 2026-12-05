import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { AssetsService } from './assets.service.js';
import { CreateAssetDto } from './dto/create-asset.dto.js';
import { DeleteAssetQueryDto } from './dto/delete-asset-query.dto.js';
import { ListAssetsQueryDto } from './dto/list-assets-query.dto.js';
import { UpdateAssetDto } from './dto/update-asset.dto.js';
import { Asset } from './entities/asset.entity.js';

@ApiTags('assets')
@Controller('assets')
export class AssetsController {
  constructor(private readonly assetsService: AssetsService) {}

  @Post()
  @ApiCreatedResponse({ type: Asset, description: 'Asset created' })
  @ApiBadRequestResponse({
    description:
      'Invalid input, or a category or holder (location or employee) that is unknown or deleted',
  })
  @ApiConflictResponse({ description: 'Duplicate serial number' })
  create(@Body() dto: CreateAssetDto): Promise<Asset> {
    return this.assetsService.create(dto);
  }

  @Get()
  @ApiOkResponse({
    type: [Asset],
    description:
      'The assets: by asset ID unless `sort` says otherwise, and only one page of them when `pageSize` is given',
    headers: {
      'X-Total-Count': {
        description: 'How many assets there are in all, on every page',
        schema: { type: 'integer', example: 47 },
      },
    },
  })
  @ApiBadRequestResponse({
    description:
      'An unknown `sort` or `order`, a `pageSize` or `page` that is not a whole number in range, `page` without `pageSize`, or another parameter',
  })
  async findAll(
    @Query() query: ListAssetsQueryDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Asset[]> {
    const { assets, total } = await this.assetsService.findPage(query);
    res.setHeader('X-Total-Count', String(total));
    return assets;
  }

  @Get(':assetId')
  @ApiOkResponse({ type: Asset })
  @ApiBadRequestResponse({ description: 'ID is not a number' })
  @ApiNotFoundResponse({ description: 'Asset not found' })
  findOne(@Param('assetId', ParseIntPipe) assetId: number): Promise<Asset> {
    return this.assetsService.findOne(assetId);
  }

  @Patch(':assetId')
  @ApiOkResponse({
    type: Asset,
    description: 'Asset updated; its version goes up by 1',
  })
  @ApiBadRequestResponse({
    description:
      'Invalid input, missing version, non-numeric ID, holderType without holderId (or the other way round), or a category or holder that is unknown or deleted',
  })
  @ApiNotFoundResponse({ description: 'Asset not found (or deleted)' })
  @ApiConflictResponse({
    description:
      'Duplicate serial number, or the asset has changed since the version sent',
  })
  update(
    @Param('assetId', ParseIntPipe) assetId: number,
    @Body() dto: UpdateAssetDto,
  ): Promise<Asset> {
    return this.assetsService.update(assetId, dto);
  }

  @Delete(':assetId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description: 'Asset deleted (soft delete: the row is kept, marked deleted)',
  })
  @ApiBadRequestResponse({
    description: 'ID is not a number, or version is missing or invalid',
  })
  @ApiNotFoundResponse({ description: 'Asset not found (or already deleted)' })
  @ApiConflictResponse({
    description:
      'The asset has been updated since the version sent; it was not deleted',
  })
  remove(
    @Param('assetId', ParseIntPipe) assetId: number,
    @Query() query: DeleteAssetQueryDto,
  ): Promise<void> {
    return this.assetsService.remove(assetId, query.version);
  }
}
