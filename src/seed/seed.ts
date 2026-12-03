// Fills the database with synthetic assets (see seed-data.ts), for trying out
// the app.
//
//   npm run seed            adds 100 assets
//   npm run seed -- 250     adds another number
//
// It adds to what is already there and deletes nothing. It writes to the
// database the app uses: DB_PATH, or data/assets.sqlite. The app can be
// running at the same time; reload the page to see the new assets.
//
// The assets are saved through AssetsService, so the app's own rules apply:
// the category must exist, and serial numbers must be unique.

import { ConflictException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule, DEFAULT_DB_PATH } from '../app.module.js';
import { AssetsService } from '../assets/assets.service.js';
import { CategoriesService } from '../categories/categories.service.js';
import { PEOPLE, generateAssets, newSerialNumber } from './seed-data.js';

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

async function seed(): Promise<void> {
  const count = parseCount(process.argv[2]);
  // The app's modules and database, without the HTTP server.
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const assets = app.get(AssetsService);
    const categories = await app.get(CategoriesService).findAll();
    const batch = generateAssets(
      count,
      categories.map((c) => c.code),
    );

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

    const total = (await assets.findAll()).length;
    const database = process.env.DB_PATH ?? DEFAULT_DB_PATH;
    console.log(
      `Added ${batch.length} assets to ${database}; it now holds ${total}.\n`,
    );
    for (const category of categories) {
      const added = batch.filter((a) => a.categoryCode === category.code);
      if (added.length === 0) continue;
      const onLoan = added.filter((a) => PEOPLE.includes(a.location)).length;
      console.log(
        `  ${category.name.padEnd(10)} ${String(added.length).padStart(4)}` +
          (onLoan ? `   (${onLoan} on loan)` : ''),
      );
    }
    const onLoan = batch.filter((a) => PEOPLE.includes(a.location)).length;
    console.log(
      `\n${onLoan} are on loan: their location is the person's name.`,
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
