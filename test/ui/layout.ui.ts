// Layout: a long table, a phone-sized screen, and the dark colour scheme.

import { LAPTOP, expect, test } from './fixtures.js';

test('scrolls a long table inside its box, with the header row and the page bar kept in view', async ({
  api,
  page,
  ui,
}) => {
  for (let i = 1; i <= 30; i++) {
    await api.create({
      ...LAPTOP,
      serialNumber: `SN-${String(i).padStart(3, '0')}`,
    });
  }
  await ui.goto();
  // 20 rows are more than the screen holds.
  await ui.pageSize.selectOption('20');
  await expect(ui.tableRows).toHaveCount(20);

  // The page itself does not scroll; the table does.
  const wrap = page.locator('.table-wrap');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= window.innerHeight,
    ),
  ).toBe(true);
  expect(await wrap.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(
    true,
  );

  await wrap.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(ui.editButton('SN-020')).toBeInViewport();
  await expect(ui.editButton('SN-001')).not.toBeInViewport();
  await expect(ui.pagination).toBeInViewport();
  // The header row stays at the top of the box.
  const header = page.getByRole('columnheader', { name: 'Serial number' });
  await expect
    .poll(async () => {
      const wrapTop = (await wrap.boundingBox())!.y;
      const headerTop = (await header.boundingBox())!.y;
      return Math.abs(headerTop - wrapTop);
    })
    .toBeLessThanOrEqual(2);
  await ui.shot('layout-long-table');
});

test('puts the labels beside their fields on a wide screen', async ({
  page,
  ui,
}) => {
  await ui.goto();
  await ui.openAdd();
  const label = (await page.locator('label[for="brand"]').boundingBox())!;
  const input = (await ui.brand.boundingBox())!;
  expect(label.x + label.width).toBeLessThanOrEqual(input.x);
});

test('fits a phone-sized screen', async ({ api, page, ui }) => {
  const width = 390;
  await page.setViewportSize({ width, height: 760 });
  await api.create({
    ...LAPTOP,
    description: 'A rather long description of this laptop. '.repeat(8).trim(),
  });
  await ui.goto();

  // No sideways scrolling of the page.
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width);

  await ui.openAdd();
  const dialog = (await ui.dialog.boundingBox())!;
  expect(dialog.x).toBeGreaterThanOrEqual(0);
  expect(dialog.x + dialog.width).toBeLessThanOrEqual(width);
  // Labels sit above their fields.
  const label = (await page.locator('label[for="brand"]').boundingBox())!;
  const input = (await ui.brand.boundingBox())!;
  expect(label.y + label.height).toBeLessThanOrEqual(input.y + 1);

  // With every error showing, the buttons are still on screen.
  await ui.save.click();
  await expect(ui.fieldError('brand')).toHaveText('Brand is required.');
  await expect(ui.fieldError('brand')).toBeInViewport();
  await expect(ui.save).toBeInViewport();
  await ui.shot('layout-narrow-errors');
});

test('follows the dark colour scheme', async ({ page, ui }) => {
  const background = () =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  await page.emulateMedia({ colorScheme: 'light' });
  await ui.goto();
  expect(await background()).toBe('rgb(246, 247, 249)');

  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await background()).toBe('rgb(20, 23, 28)');
  await ui.shot('layout-dark');
});
