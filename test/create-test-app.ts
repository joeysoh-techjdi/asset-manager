import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

/**
 * Boots the real AppModule against a fresh in-memory SQLite database, with the
 * same prefix, validation and static files as main.ts. The default categories
 * are added on startup, as in the real app.
 */
export async function createTestApp(): Promise<NestExpressApplication> {
  // Never touch the real database file, whatever the environment says.
  process.env.DB_PATH = ':memory:';

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: ['error', 'warn'],
  });
  configureApp(app);
  await app.init();
  return app;
}
