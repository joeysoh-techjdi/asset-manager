// Shared setup for the browser tests in this folder (test/ui/*.ui.ts).
//
// Every test starts from the same state: no assets; the five default
// categories, under their default names and with the IDs the app gives them in
// a new database (1 to 5); and the standard locations and employee below, which
// the first reset adds (IDs 1 and 2, and 1), for the assets to be held by. What
// a test adds is deleted before the next test, and what it renames is renamed
// back. A test must not delete a default category or a standard location or
// employee: deletes are soft, so it could not come back with the same ID.

import { join } from 'node:path';
import {
  test as base,
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from '@playwright/test';

export { expect };

export interface Category {
  categoryId: number;
  name: string;
}

export interface Employee {
  employeeId: number;
  name: string;
}

export interface Location {
  locationId: number;
  description: string;
}

export type HolderType = 'location' | 'employee';

export interface Asset {
  assetId: number;
  serialNumber: string;
  categoryId: number;
  category: Category;
  brand: string;
  holderType: HolderType;
  holderId: number;
  holderName: string;
  description: string | null;
  version: number;
}

export interface NewAsset {
  serialNumber: string;
  categoryId: number;
  brand: string;
  holderType: HolderType;
  holderId: number;
  description?: string | null;
}

/** A request from the page that changes data. */
export interface Write {
  /** Method and path, e.g. "POST /api/assets". */
  call: string;
  /** The JSON body, or null when there is none. */
  body: unknown;
}

/** The confirm() dialogs the page opened, and how the next ones are answered. */
export interface Confirms {
  messages: string[];
  /** true: OK (the default). false: Cancel. */
  accept: boolean;
}

export const FIELDS = [
  'serialNumber',
  'categoryId',
  'brand',
  'holder',
  'description',
] as const;
export type FieldName = (typeof FIELDS)[number];

/** The IDs of the categories the app adds to a new database. */
export const CATEGORY = {
  Laptop: 1,
  Desktop: 2,
  Monitor: 3,
  Phone: 4,
  Printer: 5,
} as const;

/** The default categories, in the drop-down's order (by name). */
export const DEFAULT_CATEGORIES: readonly Category[] = [
  { categoryId: CATEGORY.Desktop, name: 'Desktop' },
  { categoryId: CATEGORY.Laptop, name: 'Laptop' },
  { categoryId: CATEGORY.Monitor, name: 'Monitor' },
  { categoryId: CATEGORY.Phone, name: 'Phone' },
  { categoryId: CATEGORY.Printer, name: 'Printer' },
];

/** The standard locations every test starts with, by description. */
export const HQ_FLOOR_2: Location = {
  locationId: 1,
  description: 'HQ Floor 2',
};
export const HQ_FLOOR_3: Location = {
  locationId: 2,
  description: 'HQ Floor 3',
};
export const STANDARD_LOCATIONS: readonly Location[] = [HQ_FLOOR_2, HQ_FLOOR_3];

/** The standard employee every test starts with. */
export const GRACE: Employee = { employeeId: 1, name: 'Grace Okafor' };
export const STANDARD_EMPLOYEES: readonly Employee[] = [GRACE];

/** The asset fields that put it at a location. */
export function at(location: Location) {
  return { holderType: 'location', holderId: location.locationId } as const;
}

/** The asset fields that lend it to an employee. */
export function lentTo(employee: Employee) {
  return { holderType: 'employee', holderId: employee.employeeId } as const;
}

/** The "Held by" option value for a holder, as the page makes it. */
export function holderValue(holder: Pick<NewAsset, 'holderType' | 'holderId'>) {
  return `${holder.holderType}:${holder.holderId}`;
}

export const PLACEHOLDER = 'Select a category…';
export const HOLDER_PLACEHOLDER = 'Select a location or employee…';
export const EMPTY_ROW = 'No assets yet. Click Add new to add one.';

export const LAPTOP = {
  serialNumber: 'SN-UI-1',
  categoryId: CATEGORY.Laptop,
  brand: 'DELL', // the API stores serial numbers and brands in upper case
  ...at(HQ_FLOOR_2),
  description: 'Latitude 7440',
} satisfies NewAsset;

export const MONITOR = {
  serialNumber: 'SN-UI-2',
  categoryId: CATEGORY.Monitor,
  brand: 'LG',
  ...at(HQ_FLOOR_3),
} satisfies NewAsset;

/** The "Held by" cell: "HQ Floor 2", or "Grace Okafor (on loan)". */
export function holderCell(asset: Asset): string {
  return asset.holderType === 'employee'
    ? `${asset.holderName} (on loan)`
    : asset.holderName;
}

/** The cells the table shows for an asset, Actions left out. */
export function rowOf(asset: Asset): string[] {
  return [
    String(asset.assetId),
    asset.serialNumber,
    asset.category.name,
    asset.brand,
    holderCell(asset),
    asset.description ?? '',
  ];
}

// ------------------------------------------------------------ API

/** The REST API, called directly: setting up data, and "someone else" changing it. */
export class Api {
  constructor(private readonly request: APIRequestContext) {}

  async assets(): Promise<Asset[]> {
    return json(await this.request.get('/api/assets'), 200);
  }

  async asset(assetId: number): Promise<Asset> {
    return json(await this.request.get(`/api/assets/${assetId}`), 200);
  }

  /** The status of GET /api/assets/:assetId, e.g. 404 once it is deleted. */
  async assetStatus(assetId: number): Promise<number> {
    return (await this.request.get(`/api/assets/${assetId}`)).status();
  }

  async create(data: NewAsset): Promise<Asset> {
    return json(await this.request.post('/api/assets', { data }), 201);
  }

  async update(
    asset: Pick<Asset, 'assetId' | 'version'>,
    changes: Partial<NewAsset>,
  ): Promise<Asset> {
    const res = await this.request.patch(`/api/assets/${asset.assetId}`, {
      data: { ...changes, version: asset.version },
    });
    return json(res, 200);
  }

  async remove(asset: Pick<Asset, 'assetId' | 'version'>): Promise<void> {
    await expectStatus(
      await this.request.delete(
        `/api/assets/${asset.assetId}?version=${asset.version}`,
      ),
      204,
    );
  }

  async categories(): Promise<Category[]> {
    return json(await this.request.get('/api/categories'), 200);
  }

  async createCategory(name: string): Promise<Category> {
    return json(
      await this.request.post('/api/categories', { data: { name } }),
      201,
    );
  }

  async renameCategory(categoryId: number, name: string): Promise<Category> {
    return json(
      await this.request.patch(`/api/categories/${categoryId}`, {
        data: { name },
      }),
      200,
    );
  }

  async deleteCategory(categoryId: number): Promise<void> {
    await expectStatus(
      await this.request.delete(`/api/categories/${categoryId}`),
      204,
    );
  }

  /** The status of GET /api/categories/:categoryId, e.g. 404 once it is deleted. */
  async categoryStatus(categoryId: number): Promise<number> {
    return (await this.request.get(`/api/categories/${categoryId}`)).status();
  }

  async employees(): Promise<Employee[]> {
    return json(await this.request.get('/api/employees'), 200);
  }

  async createEmployee(name: string): Promise<Employee> {
    return json(
      await this.request.post('/api/employees', { data: { name } }),
      201,
    );
  }

  async renameEmployee(employeeId: number, name: string): Promise<Employee> {
    return json(
      await this.request.patch(`/api/employees/${employeeId}`, {
        data: { name },
      }),
      200,
    );
  }

  async deleteEmployee(employeeId: number): Promise<void> {
    await expectStatus(
      await this.request.delete(`/api/employees/${employeeId}`),
      204,
    );
  }

  async locations(): Promise<Location[]> {
    return json(await this.request.get('/api/locations'), 200);
  }

  async createLocation(description: string): Promise<Location> {
    return json(
      await this.request.post('/api/locations', { data: { description } }),
      201,
    );
  }

  async renameLocation(
    locationId: number,
    description: string,
  ): Promise<Location> {
    return json(
      await this.request.patch(`/api/locations/${locationId}`, {
        data: { description },
      }),
      200,
    );
  }

  async deleteLocation(locationId: number): Promise<void> {
    await expectStatus(
      await this.request.delete(`/api/locations/${locationId}`),
      204,
    );
  }

  /**
   * Back to the starting state: no assets, the default categories, and the
   * standard locations and employee only. Assets go first, so that no asset
   * holds on to a category, location or employee that is to be deleted.
   */
  async reset(): Promise<void> {
    for (const asset of await this.assets()) await this.remove(asset);
    const categories = await this.categories();
    const isDefault = (category: Category) =>
      DEFAULT_CATEGORIES.some((d) => d.categoryId === category.categoryId);
    for (const category of categories.filter((c) => !isDefault(c))) {
      await this.deleteCategory(category.categoryId);
    }
    for (const category of DEFAULT_CATEGORIES) {
      const current = categories.find(
        (c) => c.categoryId === category.categoryId,
      );
      if (!current) {
        throw new Error(
          `The default category ${category.name} (ID ${category.categoryId}) has been deleted. ` +
            'Tests must not delete default categories: restart the test app.',
        );
      }
      if (current.name !== category.name) {
        await this.renameCategory(category.categoryId, category.name);
      }
    }

    const employees = await this.employees();
    for (const employee of employees) {
      if (
        STANDARD_EMPLOYEES.some((s) => s.employeeId === employee.employeeId)
      ) {
        continue;
      }
      await this.deleteEmployee(employee.employeeId);
    }
    for (const standard of STANDARD_EMPLOYEES) {
      const current = employees.find(
        (e) => e.employeeId === standard.employeeId,
      );
      if (!current) {
        // Only a new database lacks it, and then it gets the expected ID.
        const created = await this.createEmployee(standard.name);
        expectStandardId(
          created.employeeId,
          standard.employeeId,
          standard.name,
        );
      } else if (current.name !== standard.name) {
        await this.renameEmployee(standard.employeeId, standard.name);
      }
    }

    const locations = await this.locations();
    for (const location of locations) {
      if (
        STANDARD_LOCATIONS.some((s) => s.locationId === location.locationId)
      ) {
        continue;
      }
      await this.deleteLocation(location.locationId);
    }
    for (const standard of STANDARD_LOCATIONS) {
      const current = locations.find(
        (l) => l.locationId === standard.locationId,
      );
      if (!current) {
        const created = await this.createLocation(standard.description);
        expectStandardId(
          created.locationId,
          standard.locationId,
          standard.description,
        );
      } else if (current.description !== standard.description) {
        await this.renameLocation(standard.locationId, standard.description);
      }
    }
  }
}

function expectStandardId(actual: number, expected: number, name: string) {
  if (actual !== expected) {
    throw new Error(
      `${name} was added with ID ${actual}, not ${expected}: a test deleted it, or the app did not start with a new database. ` +
        'Tests must not delete the standard locations and employee: restart the test app.',
    );
  }
}

async function expectStatus(res: APIResponse, status: number): Promise<void> {
  if (res.status() !== status) {
    throw new Error(
      `${res.url()} returned ${res.status()}, expected ${status}: ${await res.text()}`,
    );
  }
}

async function json<T>(res: APIResponse, status: number): Promise<T> {
  await expectStatus(res, status);
  return (await res.json()) as T;
}

// ------------------------------------------------------------ the page

/** The asset page: its parts, and the steps the tests repeat. */
export class AssetsPage {
  readonly addButton: Locator;
  readonly dialog: Locator;
  readonly dialogTitle: Locator;
  readonly serialNumber: Locator;
  readonly category: Locator;
  readonly categoryOptions: Locator;
  readonly brand: Locator;
  /** The list of brands Brand suggests, and the brands in it. */
  readonly brandList: Locator;
  readonly brandOptions: Locator;
  /** "Held by": the location or employee. */
  readonly holder: Locator;
  readonly holderOptions: Locator;
  readonly description: Locator;
  readonly save: Locator;
  readonly cancel: Locator;
  readonly formError: Locator;
  readonly pageError: Locator;
  readonly tableRows: Locator;
  /** The bar under the table, and its parts. */
  readonly pagination: Locator;
  readonly pageSize: Locator;
  readonly pageStatus: Locator;
  readonly pageNumber: Locator;
  readonly firstPage: Locator;
  readonly previousPage: Locator;
  readonly nextPage: Locator;
  readonly lastPage: Locator;

  constructor(readonly page: Page) {
    this.pagination = page.getByRole('navigation', { name: 'Pages' });
    this.pageSize = page.getByLabel('Rows per page');
    this.pageStatus = page.locator('#page-status');
    this.pageNumber = page.locator('#page-number');
    const pageButton = (name: string) =>
      this.pagination.getByRole('button', { name, exact: true });
    this.firstPage = pageButton('First');
    this.previousPage = pageButton('Previous');
    this.nextPage = pageButton('Next');
    this.lastPage = pageButton('Last');
    this.addButton = page.getByRole('button', { name: 'Add new' });
    this.dialog = page.getByRole('dialog');
    this.dialogTitle = page.locator('#dialog-title');
    this.serialNumber = page.getByLabel('Serial number');
    this.category = page.getByLabel('Category');
    this.categoryOptions = this.category.locator('option');
    this.brand = page.getByLabel('Brand');
    this.brandList = page.getByRole('listbox', { name: 'Suggestions' });
    this.brandOptions = this.brandList.getByRole('option');
    this.holder = page.getByLabel('Held by');
    this.holderOptions = this.holder.locator('option');
    this.description = page.getByLabel('Description');
    this.save = this.dialog.getByRole('button', { name: 'Save' });
    this.cancel = this.dialog.getByRole('button', { name: 'Cancel' });
    this.formError = page.locator('#form-error');
    this.pageError = page.locator('#page-error');
    this.tableRows = page.locator('#assets-body tr');
  }

  field(name: FieldName): Locator {
    const fields: Record<FieldName, Locator> = {
      serialNumber: this.serialNumber,
      categoryId: this.category,
      brand: this.brand,
      holder: this.holder,
      description: this.description,
    };
    return fields[name];
  }

  /** The message under a field. */
  fieldError(name: FieldName): Locator {
    return this.page.locator(`#${name}-error`);
  }

  editButton(serialNumber: string): Locator {
    return this.page.getByRole('button', {
      name: `Edit asset ${serialNumber}`,
      exact: true,
    });
  }

  /** A column header the table can be sorted by, and its button. */
  sortHeader(column: 'Category' | 'Brand'): Locator {
    return this.page.getByRole('columnheader', { name: column, exact: true });
  }

  sortButton(column: 'Category' | 'Brand'): Locator {
    return this.sortHeader(column).getByRole('button');
  }

  deleteButton(serialNumber: string): Locator {
    return this.page.getByRole('button', {
      name: `Delete asset ${serialNumber}`,
      exact: true,
    });
  }

  /** Opens the page and waits until the table has loaded. */
  async goto(): Promise<void> {
    await this.page.goto('/');
    await expect(this.tableRows.first()).not.toHaveText('Loading…');
  }

  async openAdd(): Promise<void> {
    await this.addButton.click();
    // The dialog opens once the categories have been fetched.
    await expect(
      this.page.getByRole('dialog', { name: 'Add asset' }),
    ).toBeVisible();
  }

  async openEdit(serialNumber: string): Promise<void> {
    await this.editButton(serialNumber).click();
    // The dialog opens once its fields are filled.
    await expect(
      this.page.getByRole('dialog', { name: 'Edit asset' }),
    ).toBeVisible();
  }

  /** Fills in the fields given; the others are left as they are. */
  async fillForm(values: Partial<NewAsset>): Promise<void> {
    if (values.serialNumber !== undefined) {
      await this.serialNumber.fill(values.serialNumber);
    }
    if (values.categoryId !== undefined) {
      await this.category.selectOption(String(values.categoryId));
    }
    if (values.brand !== undefined) await this.brand.fill(values.brand);
    if (values.holderType !== undefined && values.holderId !== undefined) {
      await this.holder.selectOption(
        holderValue({
          holderType: values.holderType,
          holderId: values.holderId,
        }),
      );
    }
    if (values.description !== undefined) {
      await this.description.fill(values.description ?? '');
    }
  }

  /**
   * Sets a field's value from a script, the way autofill or a pasted value
   * can get past the maxlength attribute, and fires the input event.
   */
  async setByScript(name: FieldName, value: string): Promise<void> {
    await this.field(name).evaluate((element, newValue) => {
      (element as HTMLInputElement).value = newValue;
      element.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  }

  /**
   * Brand's value, and the letters of it that are selected: after typing,
   * those the field added to complete the brand.
   */
  brandText(): Promise<{ value: string; added: string }> {
    return this.brand.evaluate((element) => {
      const input = element as HTMLInputElement;
      const start = input.selectionStart ?? 0;
      const end = input.selectionEnd ?? 0;
      return { value: input.value, added: input.value.slice(start, end) };
    });
  }

  /** The text of each table row's cells, Actions left out. */
  rows(): Promise<(string | null)[][]> {
    return this.tableRows.evaluateAll((trs) =>
      trs.map((tr) =>
        [...(tr as HTMLTableRowElement).cells]
          .slice(0, 6)
          .map((td) => td.textContent),
      ),
    );
  }

  /** Waits until the table shows exactly these rows. */
  async expectRows(expected: string[][]): Promise<void> {
    await expect.poll(() => this.rows()).toEqual(expected);
  }

  /** Waits until the table shows the assets with these serial numbers, in this order. */
  async expectSerials(expected: string[]): Promise<void> {
    await expect
      .poll(async () => (await this.rows()).map((row) => row[1]))
      .toEqual(expected);
  }

  /** The message under each field, or null where none is shown. */
  fieldErrors(): Promise<Record<FieldName, string | null>> {
    return this.page.evaluate(
      (names) =>
        Object.fromEntries(
          names.map((name) => {
            const error = document.getElementById(`${name}-error`)!;
            return [name, error.hidden ? null : error.textContent];
          }),
        ) as Record<FieldName, string | null>,
      [...FIELDS],
    );
  }

  /** Saves a screenshot into UI_SCREENSHOTS/<browser>/ when that is set. */
  async shot(name: string): Promise<void> {
    const dir = process.env.UI_SCREENSHOTS;
    if (!dir) return;
    await this.page.screenshot({
      path: join(dir, test.info().project.name, `${name}.png`),
    });
  }
}

/** The admin page's lists, as named in the URL's #hash. */
export type ListName = 'categories' | 'employees' | 'locations';

/** The admin page: its parts, and the steps the tests repeat. */
export class AdminPage {
  readonly heading: Locator;
  readonly sectionTitle: Locator;
  readonly addButton: Locator;
  readonly dialog: Locator;
  readonly dialogTitle: Locator;
  /** The dialog's one field: Name or Description. */
  readonly value: Locator;
  readonly valueError: Locator;
  readonly save: Locator;
  readonly cancel: Locator;
  readonly formError: Locator;
  readonly pageError: Locator;
  readonly tableRows: Locator;

  constructor(readonly page: Page) {
    this.heading = page.getByRole('heading', { level: 1 });
    this.sectionTitle = page.locator('#section-title');
    this.addButton = page.locator('#add-button');
    this.dialog = page.getByRole('dialog');
    this.dialogTitle = page.locator('#dialog-title');
    this.value = page.locator('#value');
    this.valueError = page.locator('#value-error');
    this.save = this.dialog.getByRole('button', { name: 'Save' });
    this.cancel = this.dialog.getByRole('button', { name: 'Cancel' });
    this.formError = page.locator('#form-error');
    this.pageError = page.locator('#page-error');
    this.tableRows = page.locator('#items-body tr');
  }

  tab(name: 'Categories' | 'Employees' | 'Locations'): Locator {
    return this.page
      .getByRole('navigation', { name: 'Lists' })
      .getByRole('link', { name, exact: true });
  }

  /** `noun` is category, employee or location; `text` is its name or description. */
  editButton(noun: string, id: number, text: string): Locator {
    return this.page.getByRole('button', {
      name: `Edit ${noun} ${id}: ${text}`,
      exact: true,
    });
  }

  deleteButton(noun: string, id: number, text: string): Locator {
    return this.page.getByRole('button', {
      name: `Delete ${noun} ${id}: ${text}`,
      exact: true,
    });
  }

  /** Opens the page, on the list given, and waits until the table has loaded. */
  async goto(list?: ListName): Promise<void> {
    await this.page.goto(list ? `/admin.html#${list}` : '/admin.html');
    await expect(this.sectionTitle).toHaveText(
      list ? list.charAt(0).toUpperCase() + list.slice(1) : 'Categories',
    );
    await expect(this.tableRows.first()).not.toHaveText('Loading…');
  }

  async openAdd(noun: string): Promise<void> {
    await this.addButton.click();
    await expect(
      this.page.getByRole('dialog', { name: `Add ${noun}` }),
    ).toBeVisible();
  }

  async openEdit(noun: string, id: number, text: string): Promise<void> {
    await this.editButton(noun, id, text).click();
    await expect(
      this.page.getByRole('dialog', { name: `Edit ${noun}` }),
    ).toBeVisible();
  }

  /** The text of each table row's ID and Name (or Description) cells. */
  rows(): Promise<(string | null)[][]> {
    return this.tableRows.evaluateAll((trs) =>
      trs.map((tr) =>
        [...(tr as HTMLTableRowElement).cells]
          .slice(0, 2)
          .map((td) => td.textContent),
      ),
    );
  }

  /** Waits until the table shows exactly these rows. */
  async expectRows(expected: string[][]): Promise<void> {
    await expect.poll(() => this.rows()).toEqual(expected);
  }

  /**
   * Sets the field's value from a script, the way autofill or a pasted value
   * can get past the maxlength attribute, and fires the input event.
   */
  async setByScript(value: string): Promise<void> {
    await this.value.evaluate((element, newValue) => {
      (element as HTMLInputElement).value = newValue;
      element.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  }

  /** Saves a screenshot into UI_SCREENSHOTS/<browser>/ when that is set. */
  async shot(name: string): Promise<void> {
    const dir = process.env.UI_SCREENSHOTS;
    if (!dir) return;
    await this.page.screenshot({
      path: join(dir, test.info().project.name, `${name}.png`),
    });
  }
}

/** Checks that the page sent nothing, after giving a stray request time to show up. */
export async function expectNoWrites(
  page: Page,
  writes: Write[],
): Promise<void> {
  await page.waitForTimeout(250);
  expect(writes).toEqual([]);
}

/**
 * Holds the page's requests that match, until `release()` is called. For
 * checking what the page shows while a request is in flight.
 */
export async function holdRequests(
  page: Page,
  url: string,
  method: string,
): Promise<{ release: () => void }> {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    await released;
    await route.fallback();
  });
  return { release };
}

// ------------------------------------------------------------ fixtures

interface Fixtures {
  api: Api;
  ui: AssetsPage;
  admin: AdminPage;
  writes: Write[];
  confirms: Confirms;
  resetData: void;
}

export const test = base.extend<Fixtures>({
  api: async ({ request }, use) => {
    await use(new Api(request));
  },

  // Runs before every test.
  resetData: [
    async ({ api }, use) => {
      await api.reset();
      await use();
    },
    { auto: true },
  ],

  ui: async ({ page }, use) => {
    await use(new AssetsPage(page));
  },

  admin: async ({ page }, use) => {
    await use(new AdminPage(page));
  },

  // Records every POST, PATCH and DELETE the page sends.
  writes: async ({ page }, use) => {
    const writes: Write[] = [];
    page.on('request', (request) => {
      if (request.method() === 'GET') return;
      const url = new URL(request.url());
      writes.push({
        call: `${request.method()} ${url.pathname}${url.search}`,
        body: request.postDataJSON(),
      });
    });
    await use(writes);
  },

  // Answers confirm() (OK unless a test sets accept to false). Always on:
  // without a handler, Playwright would answer Cancel.
  confirms: [
    async ({ page }, use) => {
      const confirms: Confirms = { messages: [], accept: true };
      page.on('dialog', (dialog) => {
        confirms.messages.push(dialog.message());
        void (confirms.accept ? dialog.accept() : dialog.dismiss());
      });
      await use(confirms);
    },
    { auto: true },
  ],
});
