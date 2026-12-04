import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../assets/entities/asset.entity.js';
import { Location } from './entities/location.entity.js';
import { LocationsController } from './locations.controller.js';
import { LocationsService } from './locations.service.js';

@Module({
  // Asset is registered here for the "still holds assets" check on delete.
  imports: [TypeOrmModule.forFeature([Location, Asset])],
  controllers: [LocationsController],
  providers: [LocationsService],
})
export class LocationsModule {}
