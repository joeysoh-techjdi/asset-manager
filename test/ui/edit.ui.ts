// The Edit dialog: the filled form, Save only when something changed, saving,
// and changes made by someone else in the meantime.

import {
  CATEGORY,
  GRACE,
  HQ_FLOOR_2,
  HQ_FLOOR_3,
  LAPTOP,
  MONITOR,
  at,
  expect,
  expectNoWrites,
  holderValue,
  lentTo,
  rowOf,
  test,
} from './fixtures.js';

const CONFLICT_MESSAGE =
  'Someone else changed this asset after you opened it, so your changes were not saved. Click Cancel, then Edit to load the latest version.';

test.describe('opening', () => {
  test("opens with the asset's values, and Save off", async ({ api, ui }) => {
    await api.create(LAPTOP);
    await ui.goto();
    await ui.openEdit('SN-UI-1');

    await expect(ui.dialogTitle).toHaveText('Edit asset');
    await expect(ui.serialNumber).toBeFocused();
    await expect(ui.serialNumber).toHaveValue('SN-UI-1');
    await expect(ui.category).toHaveValue(String(CATEGORY.Laptop));
    await expect(ui.category.locator('option:checked')).toHaveText('Laptop');
    await expect(ui.brand).toHaveValue('DELL');
    await expect(ui.holder).toHaveValue(holderValue(at(HQ_FLOOR_2)));
    await expect(ui.holder.locator('option:checked')).toHaveText('HQ Floor 2');
    await expect(ui.description).toHaveValue('Latitude 7440');
    await expect(ui.save).toBeDisabled();
    await expect(ui.save).toHaveAttribute(
      'title',
      'Nothing to save: no field has changed',
    );
    await expect(ui.formError).toBeHidden();
    await ui.shot('edit-nothing-changed');
  });

  test('shows a missing description as an empty field', async ({ api, ui }) => {
    await api.create(MONITOR);
    await ui.goto();
    await ui.openEdit('SN-UI-2');
    await expect(ui.description).toHaveValue('');
    await expect(ui.save).toBeDisabled();
    await ui.description.fill('27 inch');
    await expect(ui.save).toBeEnabled();
  });

  test('selects the employee an asset is on loan to', async ({ api, ui }) => {
    await api.create({ ...LAPTOP, ...lentTo(GRACE) });
    await ui.goto();
    await ui.openEdit('SN-UI-1');
    await expect(ui.holder).toHaveValue(holderValue(lentTo(GRACE)));
    await expect(ui.holder.locator('option:checked')).toHaveText(
      'Grace Okafor',
    );
    await expect(ui.save).toBeDisabled();
  });
});

test('keeps Save off until a field really changes', async ({
  api,
  page,
  ui,
  writes,
}) => {
  await api.create(LAPTOP);
  await ui.goto();
  await ui.openEdit('SN-UI-1');

  // Neither a click nor Enter sends anything while nothing has changed.
  await ui.save.click({ force: true });
  await ui.brand.press('Enter');
  await expectNoWrites(page, writes);
  await expect(ui.dialog).toBeVisible();

  await ui.brand.fill('Dell  ');
  await expect(ui.save, 'a trailing space is not a change').toBeDisabled();
  await ui.brand.fill('dell');
  await expect(ui.save, 'saved in upper case: not a change').toBeDisabled();
  await ui.brand.fill('HP');
  await expect(ui.save).toBeEnabled();
  await expect(ui.save).toHaveAttribute('title', '');
  await ui.brand.fill('Dell');
  await expect(ui.save, 'changed back: nothing to save').toBeDisabled();
  await ui.category.selectOption({ label: 'Monitor' });
  await expect(ui.save).toBeEnabled();
  await ui.category.selectOption({ label: 'Laptop' });
  await expect(ui.save).toBeDisabled();
  await ui.holder.selectOption({ label: 'Grace Okafor' });
  await expect(ui.save, 'another holder is a change').toBeEnabled();
  await ui.holder.selectOption({ label: 'HQ Floor 2' });
  await expect(ui.save).toBeDisabled();
  await ui.description.fill('');
  await expect(ui.save, 'clearing the description is a change').toBeEnabled();
});

test.describe('saving', () => {
  test('sends every field with the version, and updates the row', async ({
    api,
    ui,
    writes,
  }) => {
    const asset = await api.create(LAPTOP);
    await ui.goto();
    await ui.openEdit('SN-UI-1');
    await ui.fillForm({ brand: ' HP ', ...at(HQ_FLOOR_3) });
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();

    expect(writes).toEqual([
      {
        call: `PATCH /api/assets/${asset.assetId}`,
        body: {
          ...LAPTOP,
          brand: 'HP',
          ...at(HQ_FLOOR_3),
          version: asset.version,
        },
      },
    ]);
    const saved = await api.asset(asset.assetId);
    expect(saved).toMatchObject({ brand: 'HP', holderName: 'HQ Floor 3' });
    expect(saved.version).toBe(asset.version + 1);
    await ui.expectRows([rowOf(saved)]);
  });

  test('moves the asset to another category', async ({ api, ui }) => {
    const asset = await api.create(LAPTOP);
    await ui.goto();
    await ui.openEdit('SN-UI-1');
    await ui.category.selectOption({ label: 'Monitor' });
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();

    expect((await api.asset(asset.assetId)).categoryId).toBe(CATEGORY.Monitor);
    await expect.poll(async () => (await ui.rows())[0][2]).toBe('Monitor');
  });

  test('lends the asset to an employee, and brings it back', async ({
    api,
    ui,
    writes,
  }) => {
    const asset = await api.create(LAPTOP);
    await ui.goto();
    await ui.openEdit('SN-UI-1');
    await ui.holder.selectOption({ label: 'Grace Okafor' });
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();
    await expect
      .poll(async () => (await ui.rows())[0][4])
      .toBe('Grace Okafor (on loan)');
    expect(writes.at(-1)?.body).toMatchObject(lentTo(GRACE));

    await ui.openEdit('SN-UI-1');
    await ui.holder.selectOption({ label: 'HQ Floor 3' });
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();
    await expect.poll(async () => (await ui.rows())[0][4]).toBe('HQ Floor 3');
    expect(await api.asset(asset.assetId)).toMatchObject({
      ...at(HQ_FLOOR_3),
      version: asset.version + 2,
    });
  });

  test('saves twice in a row, each time with the latest version', async ({
    api,
    ui,
    writes,
  }) => {
    const asset = await api.create(LAPTOP);
    await ui.goto();

    await ui.openEdit('SN-UI-1');
    await ui.brand.fill('Brand 1');
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();
    await expect.poll(async () => (await ui.rows())[0][3]).toBe('BRAND 1');

    await ui.openEdit('SN-UI-1');
    await expect(ui.brand).toHaveValue('BRAND 1');
    await ui.brand.fill('Brand 2');
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();

    expect(writes.map((w) => (w.body as { version: number }).version)).toEqual([
      asset.version,
      asset.version + 1,
    ]);
    expect(await api.asset(asset.assetId)).toMatchObject({
      brand: 'BRAND 2',
      version: asset.version + 2,
    });
  });

  test('blocks a blank required field, and clears a description with null', async ({
    api,
    page,
    ui,
    writes,
  }) => {
    const asset = await api.create(LAPTOP);
    await ui.goto();
    await ui.openEdit('SN-UI-1');

    await ui.brand.fill('  ');
    await ui.save.click();
    await expect(ui.fieldError('brand')).toHaveText('Brand is required.');
    await expect(ui.brand).toBeFocused();
    await expectNoWrites(page, writes);

    await ui.brand.fill('Dell');
    await ui.description.fill('');
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();
    expect(writes.at(-1)?.body).toMatchObject({ description: null });
    expect((await api.asset(asset.assetId)).description).toBeNull();
    await expect.poll(async () => (await ui.rows())[0][5]).toBe('');
  });

  test('Cancel and Esc discard the changes', async ({
    api,
    page,
    ui,
    writes,
  }) => {
    await api.create(LAPTOP);
    await ui.goto();

    await ui.openEdit('SN-UI-1');
    await ui.brand.fill('HP');
    await ui.cancel.click();
    await expect(ui.dialog).toBeHidden();

    await ui.openEdit('SN-UI-1');
    await expect(ui.brand).toHaveValue('DELL');
    await ui.holder.selectOption({ label: 'HQ Floor 3' });
    await page.keyboard.press('Escape');
    await expect(ui.dialog).toBeHidden();

    await ui.openEdit('SN-UI-1');
    await expect(ui.holder).toHaveValue(holderValue(at(HQ_FLOOR_2)));
    await expectNoWrites(page, writes);
  });
});

test.describe('changes by someone else', () => {
  test('reports a version conflict, then saves once reopened', async ({
    api,
    ui,
    writes,
  }) => {
    const asset = await api.create(LAPTOP);
    await ui.goto();
    await ui.openEdit('SN-UI-1');

    const other = await api.update(asset, { brand: 'Changed elsewhere' });
    await ui.brand.fill('My change');
    await ui.save.click();

    await expect(ui.formError).toHaveText(CONFLICT_MESSAGE);
    await expect(ui.dialog).toBeVisible();
    expect(writes.at(-1)).toMatchObject({
      call: `PATCH /api/assets/${asset.assetId}`,
      body: { version: asset.version },
    });
    // The table is refreshed behind the dialog; the other change is kept.
    await ui.expectRows([rowOf(other)]);
    expect((await api.asset(asset.assetId)).brand).toBe('CHANGED ELSEWHERE');
    await ui.shot('edit-version-conflict');
    await ui.cancel.click();

    // Opened again: the latest version, and the save goes through.
    await ui.openEdit('SN-UI-1');
    await expect(ui.brand).toHaveValue('CHANGED ELSEWHERE');
    await expect(ui.formError).toBeHidden();
    await ui.brand.fill('My change');
    await ui.save.click();
    await expect(ui.dialog).toBeHidden();
    expect(writes.at(-1)).toEqual({
      call: `PATCH /api/assets/${asset.assetId}`,
      body: { ...LAPTOP, brand: 'MY CHANGE', version: other.version },
    });
    expect(await api.asset(asset.assetId)).toMatchObject({
      brand: 'MY CHANGE',
      version: other.version + 1,
    });
  });

  test('says when the asset was deleted by someone else', async ({
    api,
    ui,
  }) => {
    const asset = await api.create(LAPTOP);
    await ui.goto();
    await ui.openEdit('SN-UI-1');

    await api.remove(asset);
    await ui.brand.fill('My change');
    await ui.save.click();

    await expect(ui.formError).toHaveText(
      'This asset has been deleted by someone else.',
    );
    await expect(ui.dialog).toBeVisible();
    // The table behind the dialog no longer lists it.
    await expect(ui.editButton('SN-UI-1')).toHaveCount(0);
  });

  test("shows the API's message when the serial number belongs to another asset", async ({
    api,
    ui,
  }) => {
    await api.create(LAPTOP);
    const monitor = await api.create(MONITOR);
    await ui.goto();
    await ui.openEdit('SN-UI-2');
    await ui.serialNumber.fill('SN-UI-1');
    await ui.save.click();

    await expect(ui.formError).toHaveText(
      'Serial number SN-UI-1 already exists',
    );
    await expect(ui.dialog).toBeVisible();
    expect((await api.asset(monitor.assetId)).serialNumber).toBe('SN-UI-2');
  });
});
