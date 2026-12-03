// Text that looks like HTML is shown as text everywhere the page shows data:
// nothing typed into a field, or stored through the API, becomes markup.

import { LAPTOP, MONITOR, expect, test } from './fixtures.js';

const MARKUP = {
  serialNumber: '<b>SN-1</b>',
  brand: '<img src=x onerror="window.__xss=1">',
  location: '<script>window.__xss=1</script>',
  description: '<a href="#" onclick="window.__xss=1">link</a>',
};
const CATEGORY_NAME = '<i>Laptop</i>';
const TAGS = 'a, b, i, img, script';

test('shows markup in every column as text', async ({ api, page, ui }) => {
  await api.renameCategory('LAP', CATEGORY_NAME);
  const asset = await api.create({ ...MARKUP, categoryCode: 'LAP' });
  await ui.goto();

  await ui.expectRows([
    [
      String(asset.assetId),
      MARKUP.serialNumber,
      `${CATEGORY_NAME} (LAP)`,
      MARKUP.brand,
      MARKUP.location,
      MARKUP.description,
    ],
  ]);
  await expect(page.locator('#assets-body').locator(TAGS)).toHaveCount(0);
  expect(await page.evaluate(() => '__xss' in window)).toBe(false);
});

test('keeps markup unchanged in the Edit dialog', async ({ api, page, ui }) => {
  await api.renameCategory('LAP', CATEGORY_NAME);
  await api.create({ ...MARKUP, categoryCode: 'LAP' });
  await ui.goto();
  await ui.openEdit(MARKUP.serialNumber);

  await expect(ui.serialNumber).toHaveValue(MARKUP.serialNumber);
  await expect(ui.brand).toHaveValue(MARKUP.brand);
  await expect(ui.location).toHaveValue(MARKUP.location);
  await expect(ui.description).toHaveValue(MARKUP.description);
  await expect(ui.category.locator('option:checked')).toHaveText(
    `${CATEGORY_NAME} (LAP)`,
  );
  await expect(ui.save, 'nothing has changed').toBeDisabled();
  await expect(ui.dialog.locator(TAGS)).toHaveCount(0);
  expect(await page.evaluate(() => '__xss' in window)).toBe(false);
});

test('shows markup in a message from the API as text', async ({ api, ui }) => {
  await api.create({ ...LAPTOP, serialNumber: MARKUP.serialNumber });
  await ui.goto();
  await ui.openAdd();
  await ui.fillForm({ ...MONITOR, serialNumber: MARKUP.serialNumber });
  await ui.save.click();

  await expect(ui.formError).toHaveText(
    `Serial number ${MARKUP.serialNumber} already exists`,
  );
  await expect(ui.formError.locator('*')).toHaveCount(0);
});

test('shows markup in the delete messages as text', async ({
  api,
  confirms,
  ui,
}) => {
  const asset = await api.create({
    ...LAPTOP,
    serialNumber: MARKUP.serialNumber,
  });
  await ui.goto();
  await api.update(asset, { location: 'Moved' });
  await ui.deleteButton(MARKUP.serialNumber).click();

  expect(confirms.messages).toEqual([`Delete asset ${MARKUP.serialNumber}?`]);
  await expect(ui.pageError).toContainText(
    `Asset ${MARKUP.serialNumber} was not deleted`,
  );
  await expect(ui.pageError.locator('*')).toHaveCount(0);
});
