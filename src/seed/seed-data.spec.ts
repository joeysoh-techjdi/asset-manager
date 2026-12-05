import { HolderType } from '../assets/entities/asset.entity.js';
import {
  EMPLOYEES,
  LOCATIONS,
  type SeedAsset,
  type SeedCategory,
  type SeedHolders,
  generateAssets,
  newSerialNumber,
  seededRandom,
} from './seed-data.js';

const DEFAULTS: SeedCategory[] = [
  { categoryId: 1, name: 'Laptop' },
  { categoryId: 2, name: 'Desktop' },
  { categoryId: 3, name: 'Monitor' },
  { categoryId: 4, name: 'Phone' },
  { categoryId: 5, name: 'Printer' },
];
const DEFAULT_IDS = DEFAULTS.map((c) => c.categoryId);
const idOf = (name: string) =>
  DEFAULTS.find((c) => c.name === name)!.categoryId;

/** The synthetic locations and employees, with IDs from 1 as in a new database. */
const HOLDERS: SeedHolders = {
  locations: LOCATIONS.map((description, i) => ({
    locationId: i + 1,
    description,
  })),
  employees: EMPLOYEES.map((name, i) => ({ employeeId: i + 1, name })),
};
const isOnLoan = (asset: SeedAsset) => asset.holderType === HolderType.Employee;

describe('generateAssets', () => {
  it('makes the number asked for, with distinct serial numbers', () => {
    const assets = generateAssets(500, DEFAULTS, HOLDERS, seededRandom(1));
    expect(assets).toHaveLength(500);
    expect(new Set(assets.map((a) => a.serialNumber)).size).toBe(500);
  });

  it('makes assets the API accepts', () => {
    for (const asset of generateAssets(
      500,
      DEFAULTS,
      HOLDERS,
      seededRandom(2),
    )) {
      expect(DEFAULT_IDS).toContain(asset.categoryId);
      for (const field of ['serialNumber', 'brand'] as const) {
        expect(asset[field].trim()).toBe(asset[field]);
        expect(asset[field].toUpperCase()).toBe(asset[field]);
        expect(asset[field].length).toBeGreaterThan(0);
        expect(asset[field].length).toBeLessThanOrEqual(100);
      }
      if (asset.description !== null) {
        expect(asset.description.length).toBeGreaterThan(0);
        expect(asset.description.length).toBeLessThanOrEqual(500);
      }
    }
  });

  it('lends some assets to employees and puts the rest at locations', () => {
    const assets = generateAssets(1000, DEFAULTS, HOLDERS, seededRandom(3));
    const share = (name: string) => {
      const inCategory = assets.filter((a) => a.categoryId === idOf(name));
      return inCategory.filter(isOnLoan).length / inCategory.length;
    };
    for (const asset of assets) {
      const ids = isOnLoan(asset)
        ? HOLDERS.employees.map((e) => e.employeeId)
        : HOLDERS.locations.map((l) => l.locationId);
      expect(ids).toContain(asset.holderId);
    }
    // Phones and laptops are often on loan; printers never are.
    expect(share('Phone')).toBeGreaterThan(0.4);
    expect(share('Laptop')).toBeGreaterThan(0.3);
    expect(share('Printer')).toBe(0);
    const onLoan = assets.filter(isOnLoan).length;
    expect(onLoan / assets.length).toBeGreaterThan(0.2);
    expect(onLoan / assets.length).toBeLessThan(0.45);
    // Spread over most of the locations and employees.
    const used = (type: HolderType) =>
      new Set(
        assets.filter((a) => a.holderType === type).map((a) => a.holderId),
      ).size;
    expect(used(HolderType.Location)).toBe(LOCATIONS.length);
    expect(used(HolderType.Employee)).toBeGreaterThan(EMPLOYEES.length * 0.8);
  });

  it('puts everything at locations when there are no employees', () => {
    const assets = generateAssets(
      200,
      DEFAULTS,
      { locations: HOLDERS.locations, employees: [] },
      seededRandom(10),
    );
    expect(assets.filter(isOnLoan)).toEqual([]);
  });

  it('fails when there are no locations', () => {
    expect(() =>
      generateAssets(10, DEFAULTS, { ...HOLDERS, locations: [] }),
    ).toThrow('There are no locations');
  });

  it('has distinct location descriptions and employee names that the API accepts', () => {
    expect(new Set(LOCATIONS).size).toBe(LOCATIONS.length);
    expect(new Set(EMPLOYEES).size).toBe(EMPLOYEES.length);
    for (const text of [...LOCATIONS, ...EMPLOYEES]) {
      expect(text.trim()).toBe(text);
      expect(text.length).toBeGreaterThan(0);
      expect(text.length).toBeLessThanOrEqual(100);
    }
  });

  it('leaves some descriptions empty', () => {
    const assets = generateAssets(1000, DEFAULTS, HOLDERS, seededRandom(4));
    const empty = assets.filter((a) => a.description === null).length;
    expect(empty).toBeGreaterThan(50);
    expect(empty).toBeLessThan(200);
  });

  it('uses only the default categories given, found by name', () => {
    const assets = generateAssets(
      200,
      [
        { categoryId: 7, name: 'Monitor' },
        { categoryId: 8, name: 'Keyboard' },
      ],
      HOLDERS,
      seededRandom(5),
    );
    expect(new Set(assets.map((a) => a.categoryId))).toEqual(new Set([7]));
  });

  it('fails when none of the default categories exists', () => {
    expect(() =>
      generateAssets(10, [{ categoryId: 1, name: 'Notebook' }], HOLDERS),
    ).toThrow('None of the default categories');
  });

  it('makes the same assets from the same seed', () => {
    expect(generateAssets(50, DEFAULTS, HOLDERS, seededRandom(6))).toEqual(
      generateAssets(50, DEFAULTS, HOLDERS, seededRandom(6)),
    );
  });
});

describe('newSerialNumber', () => {
  it("follows the brand's style", () => {
    expect(newSerialNumber('HP', seededRandom(7))).toMatch(/^5CG[A-Z0-9]{7}$/);
    expect(newSerialNumber('Dell', seededRandom(8))).toMatch(/^[A-Z0-9]{7}$/);
    expect(newSerialNumber('Unknown', seededRandom(9))).toMatch(
      /^[A-Z0-9]{10}$/,
    );
  });

  it('finds the style of a brand in upper case, as assets store it', () => {
    // The seed tries another serial number with the asset's brand: "BENQ".
    expect(newSerialNumber('BENQ', seededRandom(7))).toMatch(/^ET[A-Z0-9]{8}$/);
  });
});
