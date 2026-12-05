// Text that looks like HTML is shown as text everywhere the page shows data:
// nothing typed into a field, or stored through the API, becomes markup.

import {
  CATEGORY,
  LAPTOP,
  MONITOR,
  at,
  expect,
  test,
  type Api,
} from './fixtures.js';

// The serial number and brand are stored in upper case, so their markup is
// too, and it comes back as sent. The description keeps its case, so it holds
// the markup that would run by itself if it were ever added as HTML.
const MARKUP = {
  serialNumber: '<B>SN-1</B>',
  brand: '<A HREF="#">DELL</A>',
  description: '<img src=x onerror="window.__xss=1">',
};
const CATEGORY_NAME = '<i>Laptop</i>';
const LOCATION_NAME = '<script>window.__xss=1</script>';
const TAGS = 'a, b, i, img, script';

/** An asset with markup in every field, its category and its location. */
async function createMarkupAsset(api: Api) {
  await api.renameCategory(CATEGORY.Laptop, CATEGORY_NAME);
  const location = await api.createLocation(LOCATION_NAME);
  return api.create({
    ...MARKUP,
    categoryId: CATEGORY.Laptop,
    ...at(location),
  });
}

test('shows markup in every column as text', async ({ api, page, ui }) => {
  const asset = await createMarkupAsset(api);
  await ui.goto();

  await ui.expectRows([
    [
      String(asset.assetId),
      MARKUP.serialNumber,
      CATEGORY_NAME,
      MARKUP.brand,
      LOCATION_NAME,
      MARKUP.description,
    ],
  ]);
  await expect(page.locator('#assets-body').locator(TAGS)).toHaveCount(0);
  expect(await page.evaluate(() => '__xss' in window)).toBe(false);
});

test('keeps markup unchanged in the Edit dialog', async ({ api, page, ui }) => {
  await createMarkupAsset(api);
  await ui.goto();
  await ui.openEdit(MARKUP.serialNumber);

  await expect(ui.serialNumber).toHaveValue(MARKUP.serialNumber);
  await expect(ui.brand).toHaveValue(MARKUP.brand);
  await expect(ui.description).toHaveValue(MARKUP.description);
  await expect(ui.category.locator('option:checked')).toHaveText(CATEGORY_NAME);
  await expect(ui.holder.locator('option:checked')).toHaveText(LOCATION_NAME);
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
  await api.update(asset, { brand: 'Changed' });
  await ui.deleteButton(MARKUP.serialNumber).click();

  expect(confirms.messages).toEqual([`Delete asset ${MARKUP.serialNumber}?`]);
  await expect(ui.pageError).toContainText(
    `Asset ${MARKUP.serialNumber} was not deleted`,
  );
  await expect(ui.pageError.locator('*')).toHaveCount(0);
});
