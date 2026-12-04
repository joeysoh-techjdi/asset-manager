// Swagger UI at /docs, which lists every API route.

import { expect, test } from './fixtures.js';

test('Swagger UI shows the API with each of its groups of routes', async ({
  page,
}) => {
  await page.goto('/docs');
  await expect(
    page.getByRole('heading', { name: /Asset Management API/ }),
  ).toBeVisible();
  for (const tag of ['assets', 'categories', 'employees', 'locations']) {
    await expect(page.locator(`#operations-tag-${tag}`)).toBeVisible();
  }
});
