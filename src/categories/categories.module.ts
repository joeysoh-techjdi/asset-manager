import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../assets/entities/asset.entity.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { Category } from './entities/category.entity.js';

@Module({
  // Asset is registered here (not imported via AssetsModule) for the
  // "category still in use" check.
  imports: [TypeOrmModule.forFeature([Category, Asset])],
  controllers: [CategoriesController],
  providers: [CategoriesService],
})
export class CategoriesModule {}
