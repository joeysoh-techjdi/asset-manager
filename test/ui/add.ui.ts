// The Add dialog: the empty form, checks before saving, saving, and errors.

import {
  CATEGORY,
  DEFAULT_CATEGORIES,
  EMPTY_ROW,
  GRACE,
  HOLDER_PLACEHOLDER,
  HQ_FLOOR_2,
  HQ_FLOOR_3,
  LAPTOP,
  MONITOR,
  PLACEHOLDER,
  at,
  expect,
  expectNoWrites,
  holdRequests,
  lentTo,
  rowOf,
  test,
} from './fixtures.js';

const DEFAULT_OPTIONS = [PLACEHOLDER, ...DEFAULT_CATEGORIES.map((c) => c.name)];
/** "Held by" with the standard locations and employee. */
const HOLDER_OPTIONS = [
  HOLDER_PLACEHOLDER,
  HQ_FLOOR_2.description,
  HQ_FLOOR_3.description,
  GRACE.name,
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
      ui.holder,
      ui.description,
    ]) {
      await expect(field).toHaveValue('');
    }
    await expect(ui.categoryOptions).toHaveText(DEFAULT_OPTIONS);
    await expect(ui.holderOptions).toHaveText(HOLDER_OPTIONS);
    await expect(ui.save).toBeEnabled();
    await expect(ui.formError).toBeHidden();
  });

  test('lists categories added or renamed after the page loaded', async ({
    api,
    ui,
  }) => {
    await ui.goto();
    const keyboard = await api.createCategory('Keyboard');
    await api.renameCategory(CATEGORY.Laptop, 'Notebook');
    await ui.openAdd();
    // Sorted by name.
    await expect(ui.categoryOptions).toHaveText([
      PLACEHOLDER,
      'Desktop',
      'Keyboard',
      'Monitor',
      'Notebook',
      'Phone',
      'Printer',
    ]);
    await expect(
      ui.category.locator('option', { hasText: 'Keyboard' }),
    ).toHaveAttribute('value', String(keyboard.categoryId));
  });

  test('offers the locations, then the employees, in groups', async ({
    api,
    ui,
  }) => {
    await ui.goto();
    // Added after the page loaded; two employees share a name.
    const store = await api.createLocation('IT Store Room');
    const danielA = await api.createEmployee('Daniel Tan');
    const danielB = await api.createEmployee('Daniel Tan');
    await ui.openAdd();

    await expect(ui.holder.locator('optgroup')).toHaveCount(2);
    const group = (label: string) =>
      ui.holder.locator(`optgroup[label="${label}"] option`);
    // Each sorted as the API sorts it; the IDs tell the two Daniels apart.
    await expect(group('Locations')).toHaveText([
      'HQ Floor 2',
      'HQ Floor 3',
      'IT Store Room',
    ]);
    await expect(group('Employees (on loan)')).toHaveText([
      `Daniel Tan (ID ${danielA.employeeId})`,
      `Daniel Tan (ID ${danielB.employeeId})`,
      'Grace Okafor',
    ]);
    await expect(
      ui.holder.locator('option', { hasText: 'IT Store Room' }),
    ).toHaveAttribute('value', `location:${store.locationId}`);
    await expect(
      ui.holder.locator('option', { hasText: 'Grace Okafor' }),
    ).toHaveAttribute('value', `employee:${GRACE.employeeId}`);
  });

  test('leaves out an empty group, and says when there is nothing to choose', async ({
    page,
    ui,
  }) => {
    await page.route('**/api/employees', (route) =>
      route.fulfill({ json: [] }),
    );
    await ui.goto();
    await ui.openAdd();
    await expect(ui.holder.locator('optgroup')).toHaveCount(1);
    await expect(ui.holderOptions).toHaveText([
      HOLDER_PLACEHOLDER,
      'HQ Floor 2',
      'HQ Floor 3',
    ]);
    await ui.cancel.click();

    await page.route('**/api/locations', (route) =>
      route.fulfill({ json: [] }),
    );
    await ui.openAdd();
    await expect(ui.holderOptions).toHaveText([
      'None yet: add a location on the Admin page',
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

  test('says so in the dialog when the locations and employees cannot be loaded', async ({
    page,
    ui,
  }) => {
    await ui.goto();
    await page.route('**/api/employees', (route) =>
      route.fulfill({
        status: 500,
        json: { statusCode: 500, message: 'Employees are unavailable' },
      }),
    );
    await ui.openAdd();
    await expect(ui.formError).toHaveText(
      'Could not load locations and employees. Employees are unavailable',
    );
    // The categories still load.
    await expect(ui.categoryOptions).toHaveText(DEFAULT_OPTIONS);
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
    await ui.fillForm({
      serialNumber: 'SN-UI-9',
      categoryId: CATEGORY.Monitor,
    });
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
      ui.holder,
      ui.description,
    ]) {
      await expect(field).toHaveValue('');
      await expect(field).not.toHaveAttribute('aria-invalid');
    }
    expect(await ui.fieldErrors()).toEqual({
      serialNumber: null,
      categoryId: null,
      brand: null,
      holder: null,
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
        categoryId: 'Choose a category.',
        brand: 'Brand is required.',
        holder: 'Choose a location or an employee.',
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
    await expect(ui.holder).toHaveAttribute('aria-invalid', 'true');
    await expect(ui.holder).toHaveAccessibleDescription(
      'Choose a location or an employee.',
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
      categoryId: CATEGORY.Laptop,
      brand: 'Dell',
      ...at(HQ_FLOOR_2),
    });
    expect(await ui.fieldErrors()).toEqual({
      serialNumber: 'Serial number is required.',
      categoryId: null,
      brand: null,
      holder: null,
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
    await ui.category.selectOption({ label: 'Laptop' });
    await expect(ui.fieldError('categoryId')).toBeHidden();

    // Back to the placeholder: no message until the next Save.
    await ui.category.selectOption('');
    await expect(ui.fieldError('categoryId')).toBeHidden();
    await ui.save.click();
    await expect(ui.fieldError('categoryId')).toHaveText('Choose a category.');
  });

  test('stops typing at each field’s maximum length', async ({ ui }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.serialNumber.fill('S'.repeat(101));
    await ui.brand.fill('B'.repeat(101));
    await ui.description.fill('D'.repeat(501));
    await expect(ui.serialNumber).toHaveValue('S'.repeat(100));
    await expect(ui.brand).toHaveValue('B'.repeat(100));
    await expect(ui.description).toHaveValue('D'.repeat(500));
  });

  test('blocks values over the maximum length', async ({
    page,
    ui,
    writes,
  }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.category.selectOption({ label: 'Laptop' });
    await ui.holder.selectOption({ label: 'HQ Floor 2' });
    // Typing stops at the limit, so set the values the way a script could.
    await ui.setByScript('serialNumber', 'S'.repeat(101));
    await ui.setByScript('brand', 'B'.repeat(101));
    await ui.setByScript('description', 'D'.repeat(501));
    await ui.save.click();

    await expect
      .poll(() => ui.fieldErrors())
      .toEqual({
        serialNumber: 'Serial number must be 100 characters or fewer.',
        categoryId: null,
        brand: 'Brand must be 100 characters or fewer.',
        holder: null,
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
      categoryId: CATEGORY.Laptop,
      brand: ' Dell',
      ...at(HQ_FLOOR_2),
      description: '  Latitude 7440 ',
    });
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();

    expect(writes).toEqual([{ call: 'POST /api/assets', body: LAPTOP }]);
    const [saved] = await api.assets();
    expect(saved).toMatchObject({ ...LAPTOP, holderName: 'HQ Floor 2' });
    await ui.expectRows([rowOf(saved)]);
  });

  test('lends the asset to an employee', async ({ api, ui, writes }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm(MONITOR);
    await ui.holder.selectOption({ label: 'Grace Okafor' });
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();

    expect(writes[0].body).toEqual({
      ...MONITOR,
      ...lentTo(GRACE),
      description: null,
    });
    const [saved] = await api.assets();
    await ui.expectRows([rowOf(saved)]);
    expect(rowOf(saved)[4]).toBe('Grace Okafor (on loan)');
  });

  test('values at the maximum length are saved', async ({ api, ui }) => {
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm({
      serialNumber: 'S'.repeat(100),
      categoryId: CATEGORY.Printer,
      brand: 'B'.repeat(100),
      ...at(HQ_FLOOR_3),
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
    await ui.brand.press('Enter');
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
    await ui.brand.press('Enter');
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
    const keyboard = await api.createCategory('Keyboard');
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm({ ...MONITOR, categoryId: keyboard.categoryId });
    await api.deleteCategory(keyboard.categoryId);
    await ui.save.click();

    await expect(ui.formError).toHaveText('Category Keyboard has been deleted');
    await expect(ui.dialog).toBeVisible();
    expect(await api.assets()).toEqual([]);
  });

  test('shows the message when the location or employee was deleted after the dialog opened', async ({
    api,
    ui,
  }) => {
    const kiosk = await api.createLocation('Pop-up Kiosk');
    const temp = await api.createEmployee('Temp Worker');
    await ui.goto();
    await ui.openAdd();
    await ui.fillForm({ ...MONITOR, ...at(kiosk) });
    await api.deleteLocation(kiosk.locationId);
    await ui.save.click();
    await expect(ui.formError).toHaveText(
      'Location Pop-up Kiosk has been deleted',
    );

    await ui.fillForm(lentTo(temp));
    await api.deleteEmployee(temp.employeeId);
    await ui.save.click();
    await expect(ui.formError).toHaveText(
      'Employee Temp Worker has been deleted',
    );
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
      ui.holder,
      ui.description,
      ui.cancel,
      ui.save,
    ]) {
      await page.keyboard.press('Tab');
      await expect(next).toBeFocused();
    }
  });
});
