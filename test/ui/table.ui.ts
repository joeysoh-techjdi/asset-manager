// The page and its table: loading, listing, and what happens when loading fails.

import {
  CATEGORY,
  EMPTY_ROW,
  GRACE,
  LAPTOP,
  MONITOR,
  expect,
  holdRequests,
  lentTo,
  test,
} from './fixtures.js';

test('has the title, the heading and the table columns', async ({
  page,
  ui,
}) => {
  await ui.goto();
  await expect(page).toHaveTitle('Asset Management');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Asset Management',
  );
  await expect(page.getByRole('columnheader')).toHaveText([
    'ID',
    'Serial number',
    'Category',
    'Brand',
    'Held by',
    'Description',
    'Actions',
  ]);
  await expect(ui.addButton).toBeVisible();
  await expect(page.getByRole('link', { name: 'Admin' })).toHaveAttribute(
    'href',
    'admin.html',
  );
  await expect(ui.pageError).toBeHidden();
  await expect(ui.dialog).toBeHidden();
});

test('shows "Loading…" until the assets arrive', async ({ page, ui }) => {
  // The page asks for one page of assets: /api/assets?page=1&pageSize=10.
  const held = await holdRequests(page, '**/api/assets?*', 'GET');
  await page.goto('/');
  await expect(ui.tableRows).toHaveText(['Loading…']);
  held.release();
  await expect(ui.tableRows).toHaveText([EMPTY_ROW]);
});

test('shows a message when there are no assets', async ({ ui }) => {
  await ui.goto();
  await expect(ui.tableRows).toHaveText([EMPTY_ROW]);
});

test('lists every asset in ID order, with Edit and Delete on each row', async ({
  api,
  ui,
}) => {
  const first = await api.create(LAPTOP);
  const second = await api.create(MONITOR);
  await ui.goto();

  await ui.expectRows([
    [
      String(first.assetId),
      'SN-UI-1',
      'Laptop',
      'Dell',
      'HQ Floor 2',
      'Latitude 7440',
    ],
    // No description: an empty cell.
    [String(second.assetId), 'SN-UI-2', 'Monitor', 'LG', 'HQ Floor 3', ''],
  ]);
  for (const serialNumber of ['SN-UI-1', 'SN-UI-2']) {
    await expect(ui.editButton(serialNumber)).toBeVisible();
    await expect(ui.deleteButton(serialNumber)).toBeVisible();
  }
});

test("shows a category's current name after it is renamed", async ({
  api,
  ui,
}) => {
  await api.create(LAPTOP);
  await api.renameCategory(CATEGORY.Laptop, 'Notebook');
  await ui.goto();
  await expect.poll(async () => (await ui.rows())[0][2]).toBe('Notebook');
});

test('marks an asset on loan, with the employee’s current name', async ({
  api,
  ui,
}) => {
  await api.create({ ...LAPTOP, ...lentTo(GRACE) });
  await ui.goto();
  await expect
    .poll(async () => (await ui.rows())[0][4])
    .toBe('Grace Okafor (on loan)');

  await api.renameEmployee(GRACE.employeeId, 'Grace Okafor-Mensah');
  await ui.goto();
  await expect
    .poll(async () => (await ui.rows())[0][4])
    .toBe('Grace Okafor-Mensah (on loan)');
});

test('shows an error when the assets cannot be loaded', async ({
  page,
  ui,
}) => {
  await page.route('**/api/assets?*', (route) =>
    route.fulfill({
      status: 500,
      json: { statusCode: 500, message: 'Database is locked' },
    }),
  );
  await page.goto('/');
  await expect(ui.pageError).toHaveText(
    'Could not load assets. Database is locked',
  );
  await expect(ui.tableRows).toHaveText(['Assets could not be loaded.']);
});

test('shows an error when the server cannot be reached', async ({
  page,
  ui,
}) => {
  await page.route('**/api/assets?*', (route) => route.abort('failed'));
  await page.goto('/');
  // The rest of the message is the browser's own, and differs between browsers.
  await expect(ui.pageError).toHaveText(/^Could not load assets\. \S/);
  await expect(ui.tableRows).toHaveText(['Assets could not be loaded.']);
});

test('shows an error when the categories cannot be loaded', async ({
  page,
  ui,
}) => {
  test.fail(
    true,
    'Known bug in public/app.js: init() shows this banner, then loadAssets() hides it as soon as the assets load. Remove this line once it is fixed.',
  );
  await page.route('**/api/categories', (route) =>
    route.fulfill({
      status: 500,
      json: { statusCode: 500, message: 'Categories are unavailable' },
    }),
  );
  await page.goto('/');
  await expect(ui.tableRows).toHaveText([EMPTY_ROW]);
  await expect(ui.pageError).toHaveText(
    'Could not load categories. Categories are unavailable',
  );
});
