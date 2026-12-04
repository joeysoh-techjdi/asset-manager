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
import { CategoriesService } from './categories.service.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { Category } from './entities/category.entity.js';

@ApiTags('categories')
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Post()
  @ApiCreatedResponse({ type: Category, description: 'Category created' })
  @ApiBadRequestResponse({ description: 'Invalid input' })
  @ApiConflictResponse({ description: 'Duplicate name' })
  create(@Body() dto: CreateCategoryDto): Promise<Category> {
    return this.categoriesService.create(dto);
  }

  @Get()
  @ApiOkResponse({
    type: [Category],
    description: 'The categories that are not deleted, by name',
  })
  findAll(): Promise<Category[]> {
    return this.categoriesService.findAll();
  }

  @Get(':categoryId')
  @ApiOkResponse({ type: Category })
  @ApiBadRequestResponse({ description: 'ID is not a number' })
  @ApiNotFoundResponse({ description: 'Category not found (or deleted)' })
  findOne(
    @Param('categoryId', ParseIntPipe) categoryId: number,
  ): Promise<Category> {
    return this.categoriesService.findOne(categoryId);
  }

  @Patch(':categoryId')
  @ApiOkResponse({ type: Category, description: 'Category renamed' })
  @ApiBadRequestResponse({
    description: 'Invalid input, including an attempt to change the ID',
  })
  @ApiNotFoundResponse({ description: 'Category not found (or deleted)' })
  @ApiConflictResponse({ description: 'Duplicate name' })
  update(
    @Param('categoryId', ParseIntPipe) categoryId: number,
    @Body() dto: UpdateCategoryDto,
  ): Promise<Category> {
    return this.categoriesService.update(categoryId, dto);
  }

  @Delete(':categoryId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description:
      'Category deleted (soft delete: the row is kept, marked deleted)',
  })
  @ApiBadRequestResponse({ description: 'ID is not a number' })
  @ApiNotFoundResponse({
    description: 'Category not found (or already deleted)',
  })
  @ApiConflictResponse({
    description: 'Category is still used by assets that are not deleted',
  })
  remove(@Param('categoryId', ParseIntPipe) categoryId: number): Promise<void> {
    return this.categoriesService.remove(categoryId);
  }
}
