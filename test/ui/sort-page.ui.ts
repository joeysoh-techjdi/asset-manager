// Sorting the table by category or brand, and moving through its pages.

import {
  type Api,
  CATEGORY,
  EMPTY_ROW,
  LAPTOP,
  expect,
  holdRequests,
  test,
} from './fixtures.js';

/** Adds laptops SN-01 to SN-<count>, in that order (so also in ID order). */
async function addLaptops(api: Api, count: number): Promise<void> {
  for (let i = 1; i <= count; i++) {
    await api.create({ ...LAPTOP, serialNumber: serial(i) });
  }
}

function serial(n: number): string {
  return `SN-${String(n).padStart(2, '0')}`;
}

/** SN-<from> to SN-<to>. */
function serials(from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, i) => serial(from + i));
}

test.describe('sorting', () => {
  test('sorts by category: A to Z, then Z to A, then by ID again', async ({
    api,
    ui,
  }) => {
    await api.create({ ...LAPTOP, serialNumber: 'SN-1' }); // Laptop
    await api.create({
      ...LAPTOP,
      serialNumber: 'SN-2',
      categoryId: CATEGORY.Monitor,
    });
    await api.create({
      ...LAPTOP,
      serialNumber: 'SN-3',
      categoryId: CATEGORY.Desktop,
    });
    await ui.goto();
    const category = ui.sortHeader('Category');
    const button = ui.sortButton('Category');
    await ui.expectSerials(['SN-1', 'SN-2', 'SN-3']);
    await expect(category).not.toHaveAttribute('aria-sort');
    await expect(button).toHaveAttribute('title', 'Sort by category, A to Z');

    await button.click();
    await ui.expectSerials(['SN-3', 'SN-1', 'SN-2']); // Desktop, Laptop, Monitor
    await expect(category).toHaveAttribute('aria-sort', 'ascending');
    await expect(button).toHaveAttribute('title', 'Sort by category, Z to A');
    await expect(ui.sortHeader('Brand')).not.toHaveAttribute('aria-sort');

    await button.click();
    await ui.expectSerials(['SN-2', 'SN-1', 'SN-3']);
    await expect(category).toHaveAttribute('aria-sort', 'descending');
    await expect(button).toHaveAttribute('title', 'Sort by ID again');

    await button.click();
    await ui.expectSerials(['SN-1', 'SN-2', 'SN-3']);
    await expect(category).not.toHaveAttribute('aria-sort');
  });

  test('sorts by brand, ignoring case', async ({ api, ui }) => {
    await api.create({ ...LAPTOP, serialNumber: 'SN-1', brand: 'Lenovo' });
    await api.create({ ...LAPTOP, serialNumber: 'SN-2', brand: 'acme' });
    await api.create({ ...LAPTOP, serialNumber: 'SN-3', brand: 'Dell' });
    await ui.goto();

    await ui.sortButton('Brand').click();
    await ui.expectSerials(['SN-2', 'SN-3', 'SN-1']); // acme, Dell, Lenovo
    await expect(ui.sortHeader('Brand')).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await ui.sortButton('Brand').click();
    await ui.expectSerials(['SN-1', 'SN-3', 'SN-2']);

    // Another column starts at A to Z, and takes the mark.
    await ui.sortButton('Category').click();
    await expect(ui.sortHeader('Category')).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    await expect(ui.sortHeader('Brand')).not.toHaveAttribute('aria-sort');
  });

  test('sorting starts again at the first page', async ({ api, ui }) => {
    await addLaptops(api, 15);
    await ui.goto();
    await ui.nextPage.click();
    await expect(ui.pageNumber).toHaveText('Page 2 of 2');

    await ui.sortButton('Brand').click();
    await expect(ui.pageNumber).toHaveText('Page 1 of 2');
    // Every brand is Dell: the tie keeps them in ID order.
    await ui.expectSerials(serials(1, 10));
  });
});

test.describe('pages', () => {
  test('shows 10 assets to a page, asking the API for those only', async ({
    api,
    page,
    ui,
  }) => {
    await addLaptops(api, 25);
    const request = page.waitForRequest((r) =>
      r.url().includes('/api/assets?'),
    );
    await ui.goto();
    const query = new URL((await request).url()).searchParams;
    expect(Object.fromEntries(query)).toEqual({ page: '1', pageSize: '10' });

    await ui.expectSerials(serials(1, 10));
    await expect(ui.pageStatus).toHaveText('1–10 of 25');
    await expect(ui.pageNumber).toHaveText('Page 1 of 3');
    await expect(ui.pageSize).toHaveValue('10');
    await expect(ui.firstPage).toBeDisabled();
    await expect(ui.previousPage).toBeDisabled();
    await expect(ui.nextPage).toBeEnabled();
    await expect(ui.lastPage).toBeEnabled();

    await ui.nextPage.click();
    await ui.expectSerials(serials(11, 20));
    await expect(ui.pageStatus).toHaveText('11–20 of 25');
    await expect(ui.pageNumber).toHaveText('Page 2 of 3');
    await expect(ui.firstPage).toBeEnabled();
    await expect(ui.previousPage).toBeEnabled();

    await ui.lastPage.click();
    await ui.expectSerials(serials(21, 25));
    await expect(ui.pageStatus).toHaveText('21–25 of 25');
    await expect(ui.pageNumber).toHaveText('Page 3 of 3');
    await expect(ui.nextPage).toBeDisabled();
    await expect(ui.lastPage).toBeDisabled();

    await ui.previousPage.click();
    await ui.expectSerials(serials(11, 20));
    await ui.firstPage.click();
    await ui.expectSerials(serials(1, 10));
  });

  test('shows 20 to a page, keeping the first row in view', async ({
    api,
    ui,
  }) => {
    await addLaptops(api, 45);
    await ui.goto();
    await ui.nextPage.click();
    await ui.nextPage.click();
    await ui.expectSerials(serials(21, 30));

    await ui.pageSize.selectOption('20');
    await ui.expectSerials(serials(21, 40));
    await expect(ui.pageStatus).toHaveText('21–40 of 45');
    await expect(ui.pageNumber).toHaveText('Page 2 of 3');

    await ui.pageSize.selectOption('10');
    await ui.expectSerials(serials(21, 30));
    await expect(ui.pageNumber).toHaveText('Page 3 of 5');
  });

  test('keeps the page and the sort after an edit', async ({ api, ui }) => {
    await addLaptops(api, 15);
    await ui.goto();
    await ui.sortButton('Brand').click();
    await ui.nextPage.click();
    await ui.expectSerials(serials(11, 15));

    await ui.openEdit('SN-12');
    await ui.description.fill('Changed');
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();
    await expect
      .poll(async () => (await ui.rows()).find((row) => row[1] === 'SN-12'))
      .toContain('Changed');
    await expect(ui.pageNumber).toHaveText('Page 2 of 2');
    await expect(ui.sortHeader('Brand')).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
  });

  test('moves to the page before when the last page empties', async ({
    api,
    ui,
  }) => {
    await addLaptops(api, 11);
    await ui.goto();
    await ui.lastPage.click();
    await ui.expectSerials(['SN-11']);
    await expect(ui.pageStatus).toHaveText('11 of 11');

    await ui.deleteButton('SN-11').click();
    await ui.expectSerials(serials(1, 10));
    await expect(ui.pageStatus).toHaveText('1–10 of 10');
    await expect(ui.pageNumber).toHaveText('Page 1 of 1');
    await expect(ui.nextPage).toBeDisabled();
  });

  test('drops a page that arrives after a newer one was asked for', async ({
    api,
    page,
    ui,
  }) => {
    await addLaptops(api, 25);
    await ui.goto();
    const held = await holdRequests(page, '**/api/assets?page=2&*', 'GET');
    await ui.nextPage.click(); // page 2: held
    await ui.nextPage.click(); // page 3
    await ui.expectSerials(serials(21, 25));

    held.release();
    await page.waitForTimeout(250);
    await ui.expectSerials(serials(21, 25));
    await expect(ui.pageNumber).toHaveText('Page 3 of 3');
  });

  test('keeps the focus on the bar when Next or Previous runs out', async ({
    api,
    page,
    ui,
  }) => {
    await addLaptops(api, 15);
    await ui.goto();
    await ui.nextPage.focus();
    await page.keyboard.press('Enter');
    await expect(ui.pageNumber).toHaveText('Page 2 of 2');
    await expect(ui.nextPage).toBeDisabled();
    await expect(ui.previousPage).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(ui.pageNumber).toHaveText('Page 1 of 2');
    await expect(ui.nextPage).toBeFocused();
  });

  test('hides the bar while there are no assets', async ({ api, ui }) => {
    await ui.goto();
    await expect(ui.tableRows).toHaveText([EMPTY_ROW]);
    await expect(ui.pagination).toBeHidden();

    await api.create(LAPTOP);
    await ui.goto();
    await expect(ui.pagination).toBeVisible();
    await expect(ui.pageStatus).toHaveText('1 of 1');
    await expect(ui.pageNumber).toHaveText('Page 1 of 1');
    for (const button of [
      ui.firstPage,
      ui.previousPage,
      ui.nextPage,
      ui.lastPage,
    ]) {
      await expect(button).toBeDisabled();
    }
    await ui.shot('table-one-page');
  });
});
