// Fills the database with synthetic locations, employees and assets (see
// seed-data.ts), for trying out the app.
//
//   npm run seed            adds 100 assets
//   npm run seed -- 250     adds another number
//
// The locations and employees in seed-data.ts are added when they are not
// there yet (by description and by name); the assets are added every time,
// spread over all the locations and employees there are. It deletes nothing.
// It writes to the database the app uses: DB_PATH, or data/assets.sqlite. The
// app can be running at the same time; reload the page to see the new data.
//
// Everything is saved through the app's services, so the app's own rules
// apply: the category and holder must exist, and serial numbers must be
// unique.

import { ConflictException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { AppModule, DEFAULT_DB_PATH } from '../app.module.js';
import { AssetsService } from '../assets/assets.service.js';
import { HolderType } from '../assets/entities/asset.entity.js';
import { CategoriesService } from '../categories/categories.service.js';
import { EmployeesService } from '../employees/employees.service.js';
import { LocationsService } from '../locations/locations.service.js';
import {
  EMPLOYEES,
  LOCATIONS,
  type SeedHolders,
  generateAssets,
  newSerialNumber,
} from './seed-data.js';

const DEFAULT_COUNT = 100;
const MAX_COUNT = 10_000;

function parseCount(arg: string | undefined): number {
  if (arg === undefined) return DEFAULT_COUNT;
  const count = Number(arg);
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new Error(
      `The number of assets must be a whole number from 1 to ${MAX_COUNT}, not "${arg}".`,
    );
  }
  return count;
}

/**
 * Adds the synthetic locations and employees that are missing, and returns
 * every location and employee there is, with how many were added.
 */
async function addHolders(
  app: INestApplicationContext,
): Promise<SeedHolders & { addedLocations: number; addedEmployees: number }> {
  const locationsService = app.get(LocationsService);
  const employeesService = app.get(EmployeesService);

  const knownLocations = new Set(
    (await locationsService.findAll()).map((l) => l.description),
  );
  const newLocations = LOCATIONS.filter((d) => !knownLocations.has(d));
  for (const description of newLocations) {
    await locationsService.create({ description });
  }

  const knownEmployees = new Set(
    (await employeesService.findAll()).map((e) => e.name),
  );
  const newEmployees = EMPLOYEES.filter((n) => !knownEmployees.has(n));
  for (const name of newEmployees) {
    await employeesService.create({ name });
  }

  return {
    locations: await locationsService.findAll(),
    employees: await employeesService.findAll(),
    addedLocations: newLocations.length,
    addedEmployees: newEmployees.length,
  };
}

async function seed(): Promise<void> {
  const count = parseCount(process.argv[2]);
  // The app's modules and database, without the HTTP server.
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const holders = await addHolders(app);
    const assets = app.get(AssetsService);
    const categories = await app.get(CategoriesService).findAll();
    const batch = generateAssets(count, categories, holders);

    for (const asset of batch) {
      for (let attempt = 1; ; attempt++) {
        try {
          await assets.create(asset);
          break;
        } catch (error) {
          // The serial number is already in the database: try another.
          if (error instanceof ConflictException && attempt < 5) {
            asset.serialNumber = newSerialNumber(asset.brand);
            continue;
          }
          throw error;
        }
      }
    }

    const database = process.env.DB_PATH ?? DEFAULT_DB_PATH;
    const total = (await assets.findAll()).length;
    console.log(
      `Added to ${database}:\n` +
        `  ${holders.addedLocations} locations (it has ${holders.locations.length})\n` +
        `  ${holders.addedEmployees} employees (it has ${holders.employees.length})\n` +
        `  ${batch.length} assets (it has ${total}):\n`,
    );
    const isOnLoan = (a: { holderType: HolderType }) =>
      a.holderType === HolderType.Employee;
    for (const category of categories) {
      const added = batch.filter((a) => a.categoryId === category.categoryId);
      if (added.length === 0) continue;
      const onLoan = added.filter(isOnLoan).length;
      console.log(
        `    ${category.name.padEnd(10)} ${String(added.length).padStart(4)}` +
          (onLoan ? `   (${onLoan} on loan)` : ''),
      );
    }
    const onLoan = batch.filter(isOnLoan).length;
    console.log(
      `\n${onLoan} of the new assets ${onLoan === 1 ? 'is' : 'are'} on loan to employees; the rest are at locations.`,
    );
  } finally {
    await app.close();
  }
}

try {
  await seed();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
