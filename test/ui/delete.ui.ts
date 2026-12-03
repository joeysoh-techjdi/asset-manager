// Deleting from the table: the confirmation, the version check, and assets
// that someone else changed or deleted in the meantime.

import {
  EMPTY_ROW,
  LAPTOP,
  MONITOR,
  expect,
  expectNoWrites,
  rowOf,
  test,
} from './fixtures.js';

test('asks first, and keeps the asset when the answer is Cancel', async ({
  api,
  confirms,
  page,
  ui,
  writes,
}) => {
  const asset = await api.create(LAPTOP);
  await ui.goto();
  confirms.accept = false;
  await ui.deleteButton('SN-UI-1').click();

  expect(confirms.messages).toEqual(['Delete asset SN-UI-1?']);
  await expectNoWrites(page, writes);
  await ui.expectRows([rowOf(asset)]);
  expect(await api.assetStatus(asset.assetId)).toBe(200);
});

test('deletes only that asset, with the version the table showed', async ({
  api,
  ui,
  writes,
}) => {
  const laptop = await api.create(LAPTOP);
  const monitor = await api.create(MONITOR);
  await ui.goto();

  await ui.deleteButton('SN-UI-1').click();
  await ui.expectRows([rowOf(monitor)]);
  expect(writes.map((w) => w.call)).toEqual([
    `DELETE /api/assets/${laptop.assetId}?version=${laptop.version}`,
  ]);
  expect(await api.assetStatus(laptop.assetId)).toBe(404);
  await expect(ui.pageError).toBeHidden();

  // The last one: the table says it is empty.
  await ui.deleteButton('SN-UI-2').click();
  await expect(ui.tableRows).toHaveText([EMPTY_ROW]);
});

test('refuses a stale version, then deletes at the latest', async ({
  api,
  confirms,
  ui,
  writes,
}) => {
  const asset = await api.create(LAPTOP);
  await ui.goto();
  // Someone else updates it after the table has loaded.
  const other = await api.update(asset, { location: 'Moved by someone else' });

  await ui.deleteButton('SN-UI-1').click();
  await expect(ui.pageError).toHaveText(
    'Asset SN-UI-1 was not deleted: it has been updated by someone else since the table was loaded. The table now shows the latest version. Check it, then delete it again if you still want to.',
  );
  expect(writes.map((w) => w.call)).toEqual([
    `DELETE /api/assets/${asset.assetId}?version=${asset.version}`,
  ]);
  // The table shows the other change, and the asset is still there.
  await ui.expectRows([rowOf(other)]);
  expect(await api.assetStatus(asset.assetId)).toBe(200);
  await ui.shot('delete-conflict');

  writes.length = 0;
  await ui.deleteButton('SN-UI-1').click();
  await expect(ui.tableRows).toHaveText([EMPTY_ROW]);
  expect(writes.map((w) => w.call)).toEqual([
    `DELETE /api/assets/${asset.assetId}?version=${other.version}`,
  ]);
  await expect(ui.pageError, 'the banner is cleared').toBeHidden();
  expect(await api.assetStatus(asset.assetId)).toBe(404);
  expect(confirms.messages).toEqual([
    'Delete asset SN-UI-1?',
    'Delete asset SN-UI-1?',
  ]);
});

test('says when someone else already deleted it', async ({ api, ui }) => {
  const asset = await api.create(LAPTOP);
  await ui.goto();
  await api.remove(asset);

  await ui.deleteButton('SN-UI-1').click();
  await expect(ui.pageError).toHaveText(
    'Asset SN-UI-1 has already been deleted by someone else.',
  );
  await expect(ui.tableRows).toHaveText([EMPTY_ROW]);
});
