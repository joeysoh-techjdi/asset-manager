// The Add dialog: the empty form, checks before saving, saving, and errors.

import {
  DEFAULT_CATEGORIES,
  EMPTY_ROW,
  LAPTOP,
  MONITOR,
  PLACEHOLDER,
  expect,
  expectNoWrites,
  holdRequests,
  rowOf,
  test,
} from './fixtures.js';

const DEFAULT_OPTIONS = [
  PLACEHOLDER,
  ...DEFAULT_CATEGORIES.map((c) => `${c.name} (${c.code})`),
];

test.describe('opening', () => {
  test('opens with an empty form', async ({ ui }) => {
    await ui.goto();
    await ui.openAdd();

    await expect(ui.dialogTitle).toHaveText('Add asset');
    await expect(ui.serialNumber).toBeFocused();
    for (const field of [
      ui.serialNumber,
      ui.category,
      ui.brand,
      ui.location,
      ui.description,
    ]) {
      await expect(field).toHaveValue('');
    }
    await expect(ui.categoryOptions).toHaveText(DEFAULT_OPTIONS);
    await expect(ui.save).toBeEnabled();
    await expect(ui.formError).toBeHidden();
  });

  test('lists categories added or renamed after the page loaded', async ({
    api,
    ui,
  }) => {
    await ui.goto();
    await api.createCategory({ code: 'KBD', name: 'Keyboard' });
    await api.renameCategory('LAP', 'Notebook');
    await ui.openAdd();
    // Sorted by name.
    await expect(ui.categoryOptions).toHaveText([
      PLACEHOLDER,
      'Desktop (DSK)',
      'Keyboard (KBD)',
      'Monitor (MON)',
      'Notebook (LAP)',
      'Phone (PHN)',
      'Printer (PRN)',
    ]);
  });

  test('says so in the dialog when the categories cannot be loaded', async ({
    page,
    ui,
  }) => {
    await ui.goto();
    await page.route('**/api/categories', (route) =>
      route.fulfill({
        status: 500,
        json: { statusCode: 500, message: 'Categories are unavailable' },
      }),
    );
    await ui.openAdd();
    await expect(ui.formError).toHaveText(
      'Could not load categories. Categories are unavailable',
    );
  });

  test('opens with a clean form after errors, or after an edit', async ({
    api,
    page,
    ui,
  }) => {
    await api.create(LAPTOP);
    await ui.goto();

    // Field errors, then Esc.
    await ui.openAdd();
    await ui.fillForm({ serialNumber: 'SN-UI-9', categoryCode: 'MON' });
    await ui.save.click();
    await expect(ui.fieldError('brand')).toBeVisible();
    await page.keyboard.press('Escape');

    // An error from the API, then Cancel.
    await ui.openAdd();
    await expect(ui.serialNumber).toHaveValue('');
    await ui.fillForm({ ...MONITOR, serialNumber: 'SN-UI-1' });
    await ui.save.click();
    await expect(ui.formError).toBeVisible();
    await ui.cancel.click();

    // The Edit dialog, then Cancel.
    await ui.openEdit('SN-UI-1');
    await ui.cancel.click();

    await ui.openAdd();
    await expect(ui.dialogTitle).toHaveText('Add asset');
    for (const field of [
      ui.serialNumber,
      ui.category,
      ui.brand,
      ui.location,
      ui.description,
    ]) {
      await expect(field).toHaveValue('');
      await expect(field).not.toHaveAttribute('aria-invalid');
    }
    expect(await ui.fieldErrors()).toEqual({
      serialNumber: null,
      categoryCode: null,
      brand: null,
      location: null,
      description: null,
    });
    await expect(ui.formError).toBeHidden();
    await expect(ui.save).toBeEnabled();
  });
});

test.describe('checks before saving', () => {
  test('blocks an empty form and points to each problem', async ({
    page,
    ui,
    writes,
  }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.save.click();

    await expect
      .poll(() => ui.fieldErrors())
      .toEqual({
        serialNumber: 'Serial number is required.',
        categoryCode: 'Choose a category.',
        brand: 'Brand is required.',
        location: 'Location is required.',
        description: null,
      });
    // Each required field is marked invalid and described by its message.
    await expect(ui.serialNumber).toHaveAttribute('aria-invalid', 'true');
    await expect(ui.serialNumber).toHaveAccessibleDescription(
      'Serial number is required.',
    );
    await expect(ui.category).toHaveAttribute('aria-invalid', 'true');
    await expect(ui.category).toHaveAccessibleDescription('Choose a category.');
    await expect(ui.brand).toHaveAttribute('aria-invalid', 'true');
    await expect(ui.brand).toHaveAccessibleDescription('Brand is required.');
    await expect(ui.location).toHaveAttribute('aria-invalid', 'true');
    await expect(ui.location).toHaveAccessibleDescription(
      'Location is required.',
    );
    await expect(ui.description).not.toHaveAttribute('aria-invalid');

    await expect(ui.serialNumber).toBeFocused();
    await expect(ui.dialog).toBeVisible();
    await expectNoWrites(page, writes);
    await ui.shot('add-empty-form-errors');
  });

  test('counts spaces as empty, and clears each message once its field is fixed', async ({
    page,
    ui,
    writes,
  }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.save.click();
    await expect(ui.fieldError('serialNumber')).toBeVisible();

    await ui.fillForm({
      serialNumber: '   ',
      categoryCode: 'LAP',
      brand: 'Dell',
      location: 'HQ Floor 2',
    });
    expect(await ui.fieldErrors()).toEqual({
      serialNumber: 'Serial number is required.',
      categoryCode: null,
      brand: null,
      location: null,
      description: null,
    });
    await expect(ui.brand).not.toHaveAttribute('aria-invalid');

    await ui.save.click();
    await expect(ui.serialNumber).toBeFocused();
    await expect(ui.fieldError('serialNumber')).toHaveText(
      'Serial number is required.',
    );
    await expectNoWrites(page, writes);
  });

  test('checks a fixed field again on the next Save', async ({ ui }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.save.click();
    await ui.category.selectOption('LAP');
    await expect(ui.fieldError('categoryCode')).toBeHidden();

    // Back to the placeholder: no message until the next Save.
    await ui.category.selectOption('');
    await expect(ui.fieldError('categoryCode')).toBeHidden();
    await ui.save.click();
    await expect(ui.fieldError('categoryCode')).toHaveText(
      'Choose a category.',
    );
  });

  test('stops typing at each field’s maximum length', async ({ ui }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.serialNumber.fill('S'.repeat(101));
    await ui.brand.fill('B'.repeat(101));
    await ui.location.fill('L'.repeat(101));
    await ui.description.fill('D'.repeat(501));
    await expect(ui.serialNumber).toHaveValue('S'.repeat(100));
    await expect(ui.brand).toHaveValue('B'.repeat(100));
    await expect(ui.location).toHaveValue('L'.repeat(100));
    await expect(ui.description).toHaveValue('D'.repeat(500));
  });

  test('blocks values over the maximum length', async ({
    page,
    ui,
    writes,
  }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.category.selectOption('LAP');
    // Typing stops at the limit, so set the values the way a script could.
    await ui.setByScript('serialNumber', 'S'.repeat(101));
    await ui.setByScript('brand', 'B'.repeat(101));
    await ui.setByScript('location', 'L'.repeat(101));
    await ui.setByScript('description', 'D'.repeat(501));
    await ui.save.click();

    await expect
      .poll(() => ui.fieldErrors())
      .toEqual({
        serialNumber: 'Serial number must be 100 characters or fewer.',
        categoryCode: null,
        brand: 'Brand must be 100 characters or fewer.',
        location: 'Location must be 100 characters or fewer.',
        description: 'Description must be 500 characters or fewer.',
      });
    await expectNoWrites(page, writes);
  });
});

test.describe('saving', () => {
  test('saves trimmed values and adds the row', async ({ api, ui, writes }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm({
      serialNumber: '  SN-UI-1 ',
      categoryCode: 'LAP',
      brand: ' Dell',
      location: 'HQ Floor 2  ',
      description: '  Latitude 7440 ',
    });
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();

    expect(writes).toEqual([{ call: 'POST /api/assets', body: LAPTOP }]);
    const [saved] = await api.assets();
    expect(saved).toMatchObject(LAPTOP);
    await ui.expectRows([rowOf(saved)]);
  });

  test('values at the maximum length are saved', async ({ api, ui }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm({
      serialNumber: 'S'.repeat(100),
      categoryCode: 'PRN',
      brand: 'B'.repeat(100),
      location: 'L'.repeat(100),
      description: 'D'.repeat(500),
    });
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();
    const [saved] = await api.assets();
    expect(saved.serialNumber).toHaveLength(100);
    expect(saved.description).toHaveLength(500);
  });

  test('sends an empty description as null', async ({ api, ui, writes }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm({ ...MONITOR, description: '   ' });
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();

    expect(writes[0].body).toEqual({ ...MONITOR, description: null });
    const [saved] = await api.assets();
    expect(saved.description).toBeNull();
    await ui.expectRows([rowOf(saved)]);
  });

  test('Enter in a field saves the form', async ({ ui, writes }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm(LAPTOP);
    await ui.location.press('Enter');
    await expect(ui.dialog).toBeHidden();
    expect(writes.map((w) => w.call)).toEqual(['POST /api/assets']);
    await expect(ui.tableRows).toHaveCount(1);
  });

  test('disables Save while saving, so the asset is sent only once', async ({
    api,
    page,
    ui,
    writes,
  }) => {
    await ui.goto();
    const held = await holdRequests(page, '**/api/assets', 'POST');
    await ui.openAdd();
    await ui.fillForm(LAPTOP);
    await ui.save.click();

    await expect(ui.save).toBeDisabled();
    await expect(ui.save).toHaveAttribute('aria-busy', 'true');
    await ui.save.click({ force: true });
    await ui.location.press('Enter');
    held.release();

    await expect(ui.dialog).toBeHidden();
    expect(writes.map((w) => w.call)).toEqual(['POST /api/assets']);
    expect(await api.assets()).toHaveLength(1);

    // Once saved, the next Add starts with Save on again.
    await ui.openAdd();
    await expect(ui.save).toBeEnabled();
    await expect(ui.save).toHaveAttribute('aria-busy', 'false');
  });

  test('accepts the serial number of a deleted asset', async ({ api, ui }) => {
    const old = await api.create(LAPTOP);
    await api.remove(old);
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm(LAPTOP);
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();

    const [saved] = await api.assets();
    expect(saved.assetId).not.toBe(old.assetId);
    await ui.expectRows([rowOf(saved)]);
  });
});

test.describe('errors from the API', () => {
  test('shows the message for a duplicate serial number, and saves once it is fixed', async ({
    api,
    ui,
  }) => {
    await api.create(LAPTOP);
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm({ ...MONITOR, serialNumber: 'SN-UI-1' });
    await ui.save.click();

    await expect(ui.formError).toHaveText(
      'Serial number SN-UI-1 already exists',
    );
    await expect(ui.dialog).toBeVisible();
    await expect(ui.save).toBeEnabled();

    await ui.serialNumber.fill('SN-UI-2');
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();
    await expect(ui.tableRows).toHaveCount(2);
  });

  test('shows the message when the category was deleted after the dialog opened', async ({
    api,
    ui,
  }) => {
    await api.createCategory({ code: 'KBD', name: 'Keyboard' });
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm({ ...MONITOR, categoryCode: 'KBD' });
    await api.deleteCategory('KBD');
    await ui.save.click();

    await expect(ui.formError).toHaveText('Category KBD does not exist');
    await expect(ui.dialog).toBeVisible();
    expect(await api.assets()).toEqual([]);
  });

  test('shows each validation message on its own line', async ({
    page,
    ui,
  }) => {
    await page.route('**/api/assets', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 400,
            json: {
              statusCode: 400,
              error: 'Bad Request',
              message: [
                'serialNumber must be shorter than or equal to 100 characters',
                'brand should not be empty',
              ],
            },
          })
        : route.fallback(),
    );
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm(LAPTOP);
    await ui.save.click();

    await expect(ui.formError).toBeVisible();
    expect(
      await ui.formError.evaluate((el) => (el as HTMLElement).innerText),
    ).toBe(
      'serialNumber must be shorter than or equal to 100 characters\nbrand should not be empty',
    );
  });

  test('shows the status when the error is not JSON', async ({ page, ui }) => {
    await page.route('**/api/assets', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 502,
            contentType: 'text/html',
            body: '<h1>Bad gateway</h1>',
          })
        : route.fallback(),
    );
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm(LAPTOP);
    await ui.save.click();

    await expect(ui.formError).toHaveText(/^Request failed: 502\b/);
    await expect(ui.formError.locator('h1')).toHaveCount(0);
    await expect(ui.dialog).toBeVisible();
  });

  test('keeps the form when the server cannot be reached', async ({
    page,
    ui,
  }) => {
    await ui.goto();
    await page.route('**/api/assets', (route) =>
      route.request().method() === 'POST'
        ? route.abort('failed')
        : route.fallback(),
    );
    await ui.openAdd();
    await ui.fillForm(LAPTOP);
    await ui.save.click();

    // The message is the browser's own, and differs between browsers.
    await expect(ui.formError).toBeVisible();
    await expect(ui.formError).not.toHaveText('');
    await expect(ui.dialog).toBeVisible();
    await expect(ui.serialNumber).toHaveValue('SN-UI-1');
    await expect(ui.save).toBeEnabled();
  });
});

test.describe('closing', () => {
  test('Cancel and Esc close the dialog without saving', async ({
    api,
    page,
    ui,
    writes,
  }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm(LAPTOP);
    await ui.cancel.click();
    await expect(ui.dialog).toBeHidden();

    await ui.openAdd();
    await ui.fillForm(LAPTOP);
    await page.keyboard.press('Escape');
    await expect(ui.dialog).toBeHidden();

    await expectNoWrites(page, writes);
    expect(await api.assets()).toEqual([]);
    await expect(ui.tableRows).toHaveText([EMPTY_ROW]);
  });

  test('returns focus to Add new when the dialog closes', async ({
    page,
    ui,
  }) => {
    await ui.goto();
    await ui.addButton.focus();
    await page.keyboard.press('Enter');
    await expect(ui.dialog).toBeVisible();
    await expect(ui.serialNumber).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(ui.dialog).toBeHidden();
    await expect(ui.addButton).toBeFocused();

    // After a save too.
    await page.keyboard.press('Enter');
    await expect(ui.dialog).toBeVisible();
    await ui.fillForm(LAPTOP);
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();
    await expect(ui.addButton).toBeFocused();
  });

  test('Tab moves through the form in order', async ({ page, ui }) => {
    await ui.goto();
    await ui.openAdd();
    await expect(ui.serialNumber).toBeFocused();
    for (const next of [
      ui.category,
      ui.brand,
      ui.location,
      ui.description,
      ui.cancel,
      ui.save,
    ]) {
      await page.keyboard.press('Tab');
      await expect(next).toBeFocused();
    }
  });
});
