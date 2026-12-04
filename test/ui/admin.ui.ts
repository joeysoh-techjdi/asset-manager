// The admin page: the categories, employees and locations, each with Add,
// Edit and Delete, and the rule that a category, employee or location that
// still has assets is not deleted.

import {
  CATEGORY,
  DEFAULT_CATEGORIES,
  LAPTOP,
  STANDARD_EMPLOYEES,
  STANDARD_LOCATIONS,
  at,
  expect,
  expectNoWrites,
  lentTo,
  test,
  type Employee,
  type Location,
} from './fixtures.js';

/** The default categories as the table shows them: ID and name, by name. */
const DEFAULT_ROWS = DEFAULT_CATEGORIES.map((c) => [
  String(c.categoryId),
  c.name,
]);

/** SQLite's default order for text: by character code. */
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The Employees table: the standard employee and these, by name then ID. */
function employeeRows(...employees: Employee[]): string[][] {
  return [...STANDARD_EMPLOYEES, ...employees]
    .sort((a, b) => byCode(a.name, b.name) || a.employeeId - b.employeeId)
    .map((e) => [String(e.employeeId), e.name]);
}

/** The Locations table: the standard locations and these, by description. */
function locationRows(...locations: Location[]): string[][] {
  return [...STANDARD_LOCATIONS, ...locations]
    .sort((a, b) => byCode(a.description, b.description))
    .map((l) => [String(l.locationId), l.description]);
}

test.describe('the page', () => {
  test('is linked from the asset page, and links back', async ({
    admin,
    page,
    ui,
  }) => {
    await ui.goto();
    await page.getByRole('link', { name: 'Admin' }).click();
    await expect(page).toHaveTitle('Admin · Asset Management');
    await expect(admin.heading).toHaveText('Admin');
    await admin.expectRows(DEFAULT_ROWS);

    await page.getByRole('link', { name: 'Back to assets' }).click();
    await expect(page).toHaveTitle('Asset Management');
    await expect(ui.addButton).toBeVisible();
  });

  test('opens on the categories, with their IDs, by name', async ({
    admin,
    page,
  }) => {
    await admin.goto();
    await expect(admin.tab('Categories')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(admin.sectionTitle).toHaveText('Categories');
    await expect(page.getByRole('columnheader')).toHaveText([
      'ID',
      'Name',
      'Actions',
    ]);
    await expect(admin.addButton).toHaveText('+ Add category');
    await admin.expectRows(DEFAULT_ROWS);
    await expect(
      admin.editButton('category', CATEGORY.Laptop, 'Laptop'),
    ).toBeVisible();
    await expect(
      admin.deleteButton('category', CATEGORY.Laptop, 'Laptop'),
    ).toBeVisible();
    await admin.shot('admin-categories');
  });

  test('switches lists with the tabs, and keeps the list in the URL', async ({
    admin,
    api,
    page,
  }) => {
    const aisha = await api.createEmployee('Aisha Rahman');
    const reception = await api.createLocation('Reception');
    await admin.goto();

    await admin.tab('Employees').click();
    await expect(page).toHaveURL(/\/admin\.html#employees$/);
    await expect(admin.tab('Employees')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(admin.tab('Categories')).not.toHaveAttribute('aria-current');
    await expect(admin.sectionTitle).toHaveText('Employees');
    await expect(admin.addButton).toHaveText('+ Add employee');
    await admin.expectRows(employeeRows(aisha));

    await admin.tab('Locations').click();
    await expect(page.getByRole('columnheader')).toHaveText([
      'ID',
      'Description',
      'Actions',
    ]);
    await expect(admin.addButton).toHaveText('+ Add location');
    await admin.expectRows(locationRows(reception));

    // Back returns to the previous list.
    await page.goBack();
    await expect(admin.tab('Employees')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await admin.expectRows(employeeRows(aisha));

    // A link straight to a list opens it.
    await page.goto('/');
    await admin.goto('locations');
    await admin.expectRows(locationRows(reception));
  });

  test('says when a list is empty', async ({ admin, page }) => {
    // Every test starts with the standard locations and employee, so the
    // lists are made empty here.
    for (const list of ['employees', 'locations']) {
      await page.route(`**/api/${list}`, (route) =>
        route.fulfill({ json: [] }),
      );
    }
    await admin.goto('employees');
    await expect(admin.tableRows).toHaveText([
      'No employees yet. Click Add employee to add one.',
    ]);
    await admin.tab('Locations').click();
    await expect(admin.tableRows).toHaveText([
      'No locations yet. Click Add location to add one.',
    ]);
  });

  test('shows an error when a list cannot be loaded', async ({
    admin,
    page,
  }) => {
    await page.route('**/api/employees', (route) =>
      route.fulfill({
        status: 500,
        json: { statusCode: 500, message: 'Database is locked' },
      }),
    );
    await admin.goto('employees');
    await expect(admin.pageError).toHaveText(
      'Could not load employees. Database is locked',
    );
    await expect(admin.tableRows).toHaveText([
      'Employees could not be loaded.',
    ]);

    // Another list loads, and the message goes.
    await admin.tab('Categories').click();
    await admin.expectRows(DEFAULT_ROWS);
    await expect(admin.pageError).toBeHidden();
  });

  test('fits a phone-sized screen', async ({ admin, api, page }) => {
    const width = 390;
    await page.setViewportSize({ width, height: 760 });
    await api.createLocation(
      'A rather long description of a place. '.repeat(2).trim(),
    );
    await admin.goto('locations');

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await expect(admin.addButton).toBeInViewport();
    await admin.shot('admin-narrow');
  });
});

test.describe('categories', () => {
  test('adds a category, trimmed, which the asset form then offers', async ({
    admin,
    api,
    ui,
    writes,
  }) => {
    await admin.goto();
    await admin.openAdd('category');
    await expect(admin.value).toBeFocused();
    await expect(admin.value).toHaveValue('');
    await expect(admin.dialog.getByLabel('Name')).toBeVisible();
    await expect(admin.save).toBeEnabled();
    await admin.value.fill('  Tablet ');
    await admin.save.click();
    await expect(admin.dialog).toBeHidden();

    expect(writes).toEqual([
      { call: 'POST /api/categories', body: { name: 'Tablet' } },
    ]);
    const tablet = (await api.categories()).find((c) => c.name === 'Tablet')!;
    await admin.expectRows([
      ...DEFAULT_ROWS,
      [String(tablet.categoryId), 'Tablet'],
    ]);

    await ui.goto();
    await ui.openAdd();
    await ui.category.selectOption({ label: 'Tablet' });
    await expect(ui.category).toHaveValue(String(tablet.categoryId));
  });

  test('renames a category, with Save off until the name changes', async ({
    admin,
    page,
    writes,
  }) => {
    await admin.goto();
    await admin.openEdit('category', CATEGORY.Laptop, 'Laptop');
    await expect(admin.dialogTitle).toHaveText('Edit category');
    await expect(admin.value).toHaveValue('Laptop');
    await expect(admin.save).toBeDisabled();
    await expect(admin.save).toHaveAttribute(
      'title',
      'Nothing to save: nothing has changed',
    );

    await admin.save.click({ force: true });
    await admin.value.press('Enter');
    await expectNoWrites(page, writes);
    await admin.value.fill('Laptop  ');
    await expect(admin.save, 'a trailing space is not a change').toBeDisabled();

    await admin.value.fill('Notebook');
    await expect(admin.save).toBeEnabled();
    await admin.save.click();
    await expect(admin.dialog).toBeHidden();
    expect(writes).toEqual([
      {
        call: `PATCH /api/categories/${CATEGORY.Laptop}`,
        body: { name: 'Notebook' },
      },
    ]);
    await expect
      .poll(() => admin.rows())
      .toContainEqual([String(CATEGORY.Laptop), 'Notebook']);
  });

  test('shows the message for a duplicate name, and saves once it is fixed', async ({
    admin,
  }) => {
    await admin.goto();
    await admin.openAdd('category');
    await admin.value.fill('Desktop');
    await admin.save.click();

    await expect(admin.formError).toHaveText(
      'Category name Desktop already exists',
    );
    await expect(admin.dialog).toBeVisible();

    await admin.value.fill('Docking station');
    await admin.save.click();
    await expect(admin.dialog).toBeHidden();
    await expect(admin.tableRows).toHaveCount(DEFAULT_ROWS.length + 1);
  });

  test('blocks an empty name and one that is too long', async ({
    admin,
    page,
    writes,
  }) => {
    await admin.goto();
    await admin.openAdd('category');

    await admin.value.fill('   ');
    await admin.save.click();
    await expect(admin.valueError).toHaveText('Name is required.');
    await expect(admin.value).toHaveAttribute('aria-invalid', 'true');
    await expect(admin.value).toHaveAccessibleDescription('Name is required.');
    await expect(admin.value).toBeFocused();

    await admin.value.fill('T');
    await expect(admin.valueError, 'cleared once fixed').toBeHidden();
    await expect(admin.value).not.toHaveAttribute('aria-invalid');

    // Typing stops at 50 characters; a script can go past it.
    await admin.value.fill('x'.repeat(51));
    await expect(admin.value).toHaveValue('x'.repeat(50));
    await admin.setByScript('x'.repeat(51));
    await admin.save.click();
    await expect(admin.valueError).toHaveText(
      'Name must be 50 characters or fewer.',
    );
    await expectNoWrites(page, writes);
  });

  test('deletes a category that no asset uses, after asking', async ({
    admin,
    api,
    confirms,
    page,
    writes,
  }) => {
    const tablet = await api.createCategory('Tablet');
    await admin.goto();

    confirms.accept = false;
    await admin.deleteButton('category', tablet.categoryId, 'Tablet').click();
    await expectNoWrites(page, writes);
    expect(await api.categoryStatus(tablet.categoryId)).toBe(200);

    confirms.accept = true;
    await admin.deleteButton('category', tablet.categoryId, 'Tablet').click();
    await admin.expectRows(DEFAULT_ROWS);
    expect(confirms.messages).toEqual([
      'Delete category Tablet?',
      'Delete category Tablet?',
    ]);
    expect(writes.map((w) => w.call)).toEqual([
      `DELETE /api/categories/${tablet.categoryId}`,
    ]);
    expect(await api.categoryStatus(tablet.categoryId)).toBe(404);
  });

  test('keeps a category while an asset uses it, and deletes it once the asset is deleted', async ({
    admin,
    api,
  }) => {
    const tablet = await api.createCategory('Tablet');
    const asset = await api.create({
      ...LAPTOP,
      categoryId: tablet.categoryId,
    });
    await admin.goto();
    const tabletRow = [String(tablet.categoryId), 'Tablet'];

    await admin.deleteButton('category', tablet.categoryId, 'Tablet').click();
    await expect(admin.pageError).toHaveText(
      'Category Tablet is used by 1 asset. Move it to another category or delete it first.',
    );
    await admin.expectRows([...DEFAULT_ROWS, tabletRow]);
    expect(await api.categoryStatus(tablet.categoryId)).toBe(200);
    await admin.shot('admin-category-in-use');

    // A deleted asset does not count.
    await api.remove(asset);
    await admin.deleteButton('category', tablet.categoryId, 'Tablet').click();
    await admin.expectRows(DEFAULT_ROWS);
    await expect(admin.pageError, 'the banner is cleared').toBeHidden();
    expect(await api.categoryStatus(tablet.categoryId)).toBe(404);
  });
});

test.describe('employees', () => {
  test('adds, renames and deletes employees, who can share a name', async ({
    admin,
    api,
  }) => {
    await admin.goto('employees');
    for (let i = 0; i < 2; i++) {
      await admin.openAdd('employee');
      await expect(admin.dialog.getByLabel('Name')).toBeVisible();
      await admin.value.fill('Daniel Tan');
      await admin.save.click();
      await expect(admin.dialog).toBeHidden();
    }
    const [first, second] = (await api.employees()).filter(
      (e) => e.name === 'Daniel Tan',
    );
    expect(second.employeeId).toBeGreaterThan(first.employeeId);
    await admin.expectRows(employeeRows(first, second));

    await admin.openEdit('employee', first.employeeId, 'Daniel Tan');
    await admin.value.fill('Daniel Tan Wei Ming');
    await admin.save.click();
    await expect(admin.dialog).toBeHidden();
    const renamed = { ...first, name: 'Daniel Tan Wei Ming' };
    await admin.expectRows(employeeRows(second, renamed));

    await admin
      .deleteButton('employee', second.employeeId, 'Daniel Tan')
      .click();
    await admin.expectRows(employeeRows(renamed));
    expect(await api.employees()).toEqual([renamed, ...STANDARD_EMPLOYEES]);
  });

  test('says when the employee was deleted by someone else while editing', async ({
    admin,
    api,
  }) => {
    const aisha = await api.createEmployee('Aisha Rahman');
    await admin.goto('employees');
    await admin.openEdit('employee', aisha.employeeId, 'Aisha Rahman');
    await api.deleteEmployee(aisha.employeeId);

    await admin.value.fill('Aisha Rahman-Lee');
    await admin.save.click();
    await expect(admin.formError).toHaveText(
      'This employee has been deleted by someone else.',
    );
    await expect(admin.dialog).toBeVisible();
    // The table behind the dialog no longer lists it.
    await expect(
      admin.editButton('employee', aisha.employeeId, 'Aisha Rahman'),
    ).toHaveCount(0);
  });

  test('says when someone else already deleted it', async ({ admin, api }) => {
    const aisha = await api.createEmployee('Aisha Rahman');
    await admin.goto('employees');
    await api.deleteEmployee(aisha.employeeId);

    await admin
      .deleteButton('employee', aisha.employeeId, 'Aisha Rahman')
      .click();
    await expect(admin.pageError).toHaveText(
      'Employee Aisha Rahman has already been deleted by someone else.',
    );
    await admin.expectRows(employeeRows());
  });

  test('keeps an employee who has an asset on loan, and deletes them once it is back', async ({
    admin,
    api,
  }) => {
    const priya = await api.createEmployee('Priya Nair');
    const asset = await api.create({ ...LAPTOP, ...lentTo(priya) });
    await admin.goto('employees');

    await admin
      .deleteButton('employee', priya.employeeId, 'Priya Nair')
      .click();
    await expect(admin.pageError).toHaveText(
      'Employee Priya Nair has 1 asset on loan. Move it to a location or another employee, or delete it, first.',
    );
    await admin.expectRows(employeeRows(priya));
    await admin.shot('admin-employee-has-assets');

    // Back at a location: the employee can go.
    await api.update(asset, at(STANDARD_LOCATIONS[0]));
    await admin
      .deleteButton('employee', priya.employeeId, 'Priya Nair')
      .click();
    await admin.expectRows(employeeRows());
    await expect(admin.pageError, 'the banner is cleared').toBeHidden();
  });
});

test.describe('locations', () => {
  test('adds, edits and deletes a location', async ({ admin, api, writes }) => {
    await admin.goto('locations');
    await admin.openAdd('location');
    await expect(admin.dialog.getByLabel('Description')).toBeVisible();
    await admin.value.fill('Meeting Room A');
    await admin.save.click();
    await expect(admin.dialog).toBeHidden();
    const room = (await api.locations()).find(
      (l) => l.description === 'Meeting Room A',
    )!;
    await admin.expectRows(locationRows(room));

    await admin.openEdit('location', room.locationId, 'Meeting Room A');
    await admin.value.fill('Meeting Room A, East Wing');
    await admin.save.click();
    await expect(admin.dialog).toBeHidden();
    await admin.expectRows(
      locationRows({ ...room, description: 'Meeting Room A, East Wing' }),
    );

    await admin
      .deleteButton('location', room.locationId, 'Meeting Room A, East Wing')
      .click();
    await admin.expectRows(locationRows());
    expect(writes).toEqual([
      { call: 'POST /api/locations', body: { description: 'Meeting Room A' } },
      {
        call: `PATCH /api/locations/${room.locationId}`,
        body: { description: 'Meeting Room A, East Wing' },
      },
      { call: `DELETE /api/locations/${room.locationId}`, body: null },
    ]);
  });

  test('shows the message for a duplicate description', async ({
    admin,
    api,
  }) => {
    await api.createLocation('Reception');
    await admin.goto('locations');
    await admin.openAdd('location');
    await admin.value.fill('Reception');
    await admin.save.click();
    await expect(admin.formError).toHaveText(
      'Location Reception already exists',
    );
    await expect(admin.dialog).toBeVisible();
  });

  test('allows a description of up to 100 characters', async ({
    admin,
    page,
    writes,
  }) => {
    await admin.goto('locations');
    await admin.openAdd('location');
    await admin.setByScript('L'.repeat(101));
    await admin.save.click();
    await expect(admin.valueError).toHaveText(
      'Description must be 100 characters or fewer.',
    );
    await expectNoWrites(page, writes);

    await admin.value.fill('L'.repeat(100));
    await admin.save.click();
    await expect(admin.dialog).toBeHidden();
  });

  test('keeps a location that has assets, and deletes it once they are gone', async ({
    admin,
    api,
  }) => {
    const lab = await api.createLocation('Test Lab');
    const asset = await api.create({ ...LAPTOP, ...at(lab) });
    await admin.goto('locations');

    await admin.deleteButton('location', lab.locationId, 'Test Lab').click();
    await expect(admin.pageError).toHaveText(
      'Location Test Lab has 1 asset. Move it to another location or an employee, or delete it, first.',
    );
    await admin.expectRows(locationRows(lab));

    // A deleted asset does not count.
    await api.remove(asset);
    await admin.deleteButton('location', lab.locationId, 'Test Lab').click();
    await admin.expectRows(locationRows());
    await expect(admin.pageError, 'the banner is cleared').toBeHidden();
  });
});

test('shows markup in names and messages as text', async ({
  admin,
  api,
  confirms,
  page,
}) => {
  const markup = '<img src=x onerror="window.__xss=1">';
  const employee = await api.createEmployee(markup);
  await admin.goto('employees');

  await admin.expectRows(employeeRows(employee));
  await admin.openEdit('employee', employee.employeeId, markup);
  await expect(admin.value).toHaveValue(markup);
  await admin.cancel.click();

  await api.deleteEmployee(employee.employeeId);
  await admin.deleteButton('employee', employee.employeeId, markup).click();
  expect(confirms.messages).toEqual([`Delete employee ${markup}?`]);
  await expect(admin.pageError).toContainText(markup);

  await expect(page.locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => '__xss' in window)).toBe(false);
});
