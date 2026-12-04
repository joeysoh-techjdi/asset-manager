import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from './assets/entities/asset.entity.js';
import { AssetsModule } from './assets/assets.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { Category } from './categories/entities/category.entity.js';
import { EmployeesModule } from './employees/employees.module.js';
import { Employee } from './employees/entities/employee.entity.js';
import { Location } from './locations/entities/location.entity.js';
import { LocationsModule } from './locations/locations.module.js';

export const DEFAULT_DB_PATH = 'data/assets.sqlite';

@Module({
  imports: [
    // forRootAsync so DB_PATH is read when the app starts, not when this file
    // is imported (the e2e tests set it to ':memory:').
    TypeOrmModule.forRootAsync({
      useFactory: () => {
        const database = process.env.DB_PATH ?? DEFAULT_DB_PATH;
        if (database !== ':memory:') {
          mkdirSync(dirname(database), { recursive: true });
        }
        return {
          type: 'better-sqlite3',
          database,
          entities: [Category, Asset, Employee, Location],
          // Creates/updates the tables automatically; fine for this scope.
          // Replace with migrations before this holds real production data.
          synchronize: true,
        };
      },
    }),
    CategoriesModule,
    AssetsModule,
    EmployeesModule,
    LocationsModule,
  ],
})
export class AppModule {}
