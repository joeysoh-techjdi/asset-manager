import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { AssetsController } from './assets.controller.js';
import { AssetsService } from './assets.service.js';
import { Asset } from './entities/asset.entity.js';

@Module({
  // Category is registered here (not imported via CategoriesModule) to check
  // that an asset's categoryCode exists.
  imports: [TypeOrmModule.forFeature([Asset, Category])],
  controllers: [AssetsController],
  providers: [AssetsService],
})
export class AssetsModule {}
