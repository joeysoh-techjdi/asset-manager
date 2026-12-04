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
import { CreateLocationDto } from './dto/create-location.dto.js';
import { UpdateLocationDto } from './dto/update-location.dto.js';
import { Location } from './entities/location.entity.js';
import { LocationsService } from './locations.service.js';

@ApiTags('locations')
@Controller('locations')
export class LocationsController {
  constructor(private readonly locationsService: LocationsService) {}

  @Post()
  @ApiCreatedResponse({ type: Location, description: 'Location created' })
  @ApiBadRequestResponse({ description: 'Invalid input' })
  @ApiConflictResponse({ description: 'Duplicate description' })
  create(@Body() dto: CreateLocationDto): Promise<Location> {
    return this.locationsService.create(dto);
  }

  @Get()
  @ApiOkResponse({
    type: [Location],
    description: 'The locations that are not deleted, by description',
  })
  findAll(): Promise<Location[]> {
    return this.locationsService.findAll();
  }

  @Get(':locationId')
  @ApiOkResponse({ type: Location })
  @ApiBadRequestResponse({ description: 'ID is not a number' })
  @ApiNotFoundResponse({ description: 'Location not found (or deleted)' })
  findOne(
    @Param('locationId', ParseIntPipe) locationId: number,
  ): Promise<Location> {
    return this.locationsService.findOne(locationId);
  }

  @Patch(':locationId')
  @ApiOkResponse({ type: Location, description: 'Location updated' })
  @ApiBadRequestResponse({
    description: 'Invalid input, including an attempt to change the ID',
  })
  @ApiNotFoundResponse({ description: 'Location not found (or deleted)' })
  @ApiConflictResponse({ description: 'Duplicate description' })
  update(
    @Param('locationId', ParseIntPipe) locationId: number,
    @Body() dto: UpdateLocationDto,
  ): Promise<Location> {
    return this.locationsService.update(locationId, dto);
  }

  @Delete(':locationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description:
      'Location deleted (soft delete: the row is kept, marked deleted)',
  })
  @ApiBadRequestResponse({ description: 'ID is not a number' })
  @ApiNotFoundResponse({
    description: 'Location not found (or already deleted)',
  })
  @ApiConflictResponse({
    description:
      'An asset that is not deleted is at the location; nothing was deleted',
  })
  remove(@Param('locationId', ParseIntPipe) locationId: number): Promise<void> {
    return this.locationsService.remove(locationId);
  }
}
