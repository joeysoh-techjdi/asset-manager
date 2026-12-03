import { join } from 'node:path';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * App-wide settings shared by main.ts and the e2e tests (the testing app does
 * not run main.ts).
 */
export function configureApp(
  app: NestExpressApplication,
): NestExpressApplication {
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      // Unknown fields, including assetId, are a 400 rather than silently dropped.
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  // Serves public/index.html at /. Resolves to <project>/public from both
  // src/ (tests) and dist/ (compiled app).
  app.useStaticAssets(join(import.meta.dirname, '..', 'public'));
  return app;
}
