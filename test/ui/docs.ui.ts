// Swagger UI at /docs, where categories are managed.

import { expect, test } from './fixtures.js';

test('Swagger UI shows the API with its assets and categories routes', async ({
  page,
}) => {
  await page.goto('/docs');
  await expect(
    page.getByRole('heading', { name: /Asset Management API/ }),
  ).toBeVisible();
  await expect(page.locator('#operations-tag-assets')).toBeVisible();
  await expect(page.locator('#operations-tag-categories')).toBeVisible();
});
