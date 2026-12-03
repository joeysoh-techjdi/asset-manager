// Shared setup for the browser tests in this folder (test/ui/*.ui.ts).
//
// Every test starts from the same state: no assets, and only the five default
// categories under their default names. Categories that a test adds or
// renames are put back afterwards, but a category that an asset has used can
// never be deleted (deleted assets keep pointing to it), so tests attach
// assets to the default categories only.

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
  code: string;
  name: string;
}

export interface Asset {
  assetId: number;
  serialNumber: string;
  categoryCode: string;
  category: Category;
  brand: string;
  location: string;
  description: string | null;
  version: number;
}

export interface NewAsset {
  serialNumber: string;
  categoryCode: string;
  brand: string;
  location: string;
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
  'categoryCode',
  'brand',
  'location',
  'description',
] as const;
export type FieldName = (typeof FIELDS)[number];

/** The categories the app adds on first start, in the drop-down's order (by name). */
export const DEFAULT_CATEGORIES: readonly Category[] = [
  { code: 'DSK', name: 'Desktop' },
  { code: 'LAP', name: 'Laptop' },
  { code: 'MON', name: 'Monitor' },
  { code: 'PHN', name: 'Phone' },
  { code: 'PRN', name: 'Printer' },
];

export const PLACEHOLDER = 'Select a category…';
export const EMPTY_ROW = 'No assets yet. Click Add new to add one.';

export const LAPTOP = {
  serialNumber: 'SN-UI-1',
  categoryCode: 'LAP',
  brand: 'Dell',
  location: 'HQ Floor 2',
  description: 'Latitude 7440',
} satisfies NewAsset;

export const MONITOR = {
  serialNumber: 'SN-UI-2',
  categoryCode: 'MON',
  brand: 'LG',
  location: 'HQ Floor 3',
} satisfies NewAsset;

/** The cells the table shows for an asset, Actions left out. */
export function rowOf(asset: Asset): string[] {
  return [
    String(asset.assetId),
    asset.serialNumber,
    `${asset.category.name} (${asset.category.code})`,
    asset.brand,
    asset.location,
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

  async createCategory(category: Category): Promise<Category> {
    return json(
      await this.request.post('/api/categories', { data: category }),
      201,
    );
  }

  async renameCategory(code: string, name: string): Promise<Category> {
    return json(
      await this.request.patch(`/api/categories/${code}`, { data: { name } }),
      200,
    );
  }

  async deleteCategory(code: string): Promise<void> {
    await expectStatus(
      await this.request.delete(`/api/categories/${code}`),
      204,
    );
  }

  /** Back to the starting state: no assets, only the default categories. */
  async reset(): Promise<void> {
    for (const asset of await this.assets()) await this.remove(asset);
    const categories = await this.categories();
    for (const category of categories) {
      if (!DEFAULT_CATEGORIES.some((d) => d.code === category.code)) {
        await this.deleteCategory(category.code);
      }
    }
    for (const category of DEFAULT_CATEGORIES) {
      const current = categories.find((c) => c.code === category.code);
      if (!current) await this.createCategory(category);
      else if (current.name !== category.name) {
        await this.renameCategory(category.code, category.name);
      }
    }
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
  readonly location: Locator;
  readonly description: Locator;
  readonly save: Locator;
  readonly cancel: Locator;
  readonly formError: Locator;
  readonly pageError: Locator;
  readonly tableRows: Locator;

  constructor(readonly page: Page) {
    this.addButton = page.getByRole('button', { name: 'Add new' });
    this.dialog = page.getByRole('dialog');
    this.dialogTitle = page.locator('#dialog-title');
    this.serialNumber = page.getByLabel('Serial number');
    this.category = page.getByLabel('Category');
    this.categoryOptions = this.category.locator('option');
    this.brand = page.getByLabel('Brand');
    this.location = page.getByLabel('Location');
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
      categoryCode: this.category,
      brand: this.brand,
      location: this.location,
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
    if (values.categoryCode !== undefined) {
      await this.category.selectOption(values.categoryCode);
    }
    if (values.brand !== undefined) await this.brand.fill(values.brand);
    if (values.location !== undefined) {
      await this.location.fill(values.location);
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
