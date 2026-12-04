import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { Employee } from '../employees/entities/employee.entity.js';
import { Location } from '../locations/entities/location.entity.js';
import { AssetsController } from './assets.controller.js';
import { AssetsService } from './assets.service.js';
import { Asset } from './entities/asset.entity.js';

@Module({
  // Category, Employee and Location are registered here (not imported via
  // their modules) to check an asset's category and holder.
  imports: [TypeOrmModule.forFeature([Asset, Category, Employee, Location])],
  controllers: [AssetsController],
  providers: [AssetsService],
})
export class AssetsModule {}
