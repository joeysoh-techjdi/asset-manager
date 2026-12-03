import {
  PEOPLE,
  PLACES,
  generateAssets,
  newSerialNumber,
  seededRandom,
} from './seed-data.js';

const DEFAULT_CODES = ['LAP', 'DSK', 'MON', 'PHN', 'PRN'];

describe('generateAssets', () => {
  it('makes the number asked for, with distinct serial numbers', () => {
    const assets = generateAssets(500, DEFAULT_CODES, seededRandom(1));
    expect(assets).toHaveLength(500);
    expect(new Set(assets.map((a) => a.serialNumber)).size).toBe(500);
  });

  it('makes assets the API accepts', () => {
    for (const asset of generateAssets(500, DEFAULT_CODES, seededRandom(2))) {
      expect(DEFAULT_CODES).toContain(asset.categoryCode);
      for (const field of ['serialNumber', 'brand', 'location'] as const) {
        expect(asset[field].trim()).toBe(asset[field]);
        expect(asset[field].length).toBeGreaterThan(0);
        expect(asset[field].length).toBeLessThanOrEqual(100);
      }
      if (asset.description !== null) {
        expect(asset.description.length).toBeGreaterThan(0);
        expect(asset.description.length).toBeLessThanOrEqual(500);
      }
    }
  });

  it('puts some assets with people and the rest in places', () => {
    const assets = generateAssets(1000, DEFAULT_CODES, seededRandom(3));
    const share = (code: string) => {
      const inCategory = assets.filter((a) => a.categoryCode === code);
      return (
        inCategory.filter((a) => PEOPLE.includes(a.location)).length /
        inCategory.length
      );
    };
    for (const asset of assets) {
      expect([...PEOPLE, ...PLACES]).toContain(asset.location);
    }
    // Phones and laptops are often on loan; printers never are.
    expect(share('PHN')).toBeGreaterThan(0.4);
    expect(share('LAP')).toBeGreaterThan(0.3);
    expect(share('PRN')).toBe(0);
    const onLoan = assets.filter((a) => PEOPLE.includes(a.location)).length;
    expect(onLoan / assets.length).toBeGreaterThan(0.2);
    expect(onLoan / assets.length).toBeLessThan(0.45);
  });

  it('leaves some descriptions empty', () => {
    const assets = generateAssets(1000, DEFAULT_CODES, seededRandom(4));
    const empty = assets.filter((a) => a.description === null).length;
    expect(empty).toBeGreaterThan(50);
    expect(empty).toBeLessThan(200);
  });

  it('uses only the categories given', () => {
    const assets = generateAssets(200, ['MON', 'XYZ'], seededRandom(5));
    expect(new Set(assets.map((a) => a.categoryCode))).toEqual(
      new Set(['MON']),
    );
  });

  it('fails when none of the default categories exists', () => {
    expect(() => generateAssets(10, ['XYZ'])).toThrow(
      'None of the default categories',
    );
  });

  it('makes the same assets from the same seed', () => {
    expect(generateAssets(50, DEFAULT_CODES, seededRandom(6))).toEqual(
      generateAssets(50, DEFAULT_CODES, seededRandom(6)),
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
});
