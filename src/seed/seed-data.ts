// Synthetic locations, employees and assets for trying out the app. seed.ts
// saves them: `npm run seed`.
//
// Each asset is a plausible device: a brand and model that fit its category, a
// serial number in that brand's style, and a description built from the model.
// It is usually at a location, but laptops and phones in particular are often
// on loan to an employee.

import { HolderType } from '../assets/entities/asset.entity.js';

export type Random = () => number;

/** What CreateAssetDto takes. */
export interface SeedAsset {
  serialNumber: string;
  categoryId: number;
  brand: string;
  holderType: HolderType;
  holderId: number;
  description: string | null;
}

interface Model {
  brand: string;
  name: string;
}

interface CategoryPlan {
  /** How common the category is, relative to the others. */
  weight: number;
  /** The share of these assets that are out on loan to someone. */
  loanRate: number;
  models: Model[];
  /** Details that may follow the model name in the description. */
  details: string[];
}

/** A category as the API returns it. */
export interface SeedCategory {
  categoryId: number;
  name: string;
}

/** The locations and employees that can hold the assets, as the API returns them. */
export interface SeedHolders {
  locations: readonly { locationId: number; description: string }[];
  employees: readonly { employeeId: number; name: string }[];
}

/**
 * What each default category holds, by the category's name. Other categories,
 * and default ones that have been renamed, are not used.
 */
const PLANS: Record<string, CategoryPlan> = {
  Laptop: {
    weight: 35,
    loanRate: 0.45,
    models: [
      { brand: 'Dell', name: 'Latitude 5440' },
      { brand: 'Dell', name: 'Latitude 7440' },
      { brand: 'Dell', name: 'XPS 13' },
      { brand: 'Lenovo', name: 'ThinkPad T14 Gen 4' },
      { brand: 'Lenovo', name: 'ThinkPad X1 Carbon Gen 11' },
      { brand: 'HP', name: 'EliteBook 840 G10' },
      { brand: 'HP', name: 'ProBook 450 G10' },
      { brand: 'Apple', name: 'MacBook Air 13" M2' },
      { brand: 'Apple', name: 'MacBook Pro 14" M3' },
    ],
    details: [
      '8 GB RAM, 256 GB SSD',
      '16 GB RAM, 512 GB SSD',
      '32 GB RAM, 1 TB SSD',
    ],
  },
  Desktop: {
    weight: 12,
    loanRate: 0.05,
    models: [
      { brand: 'Dell', name: 'OptiPlex 7010' },
      { brand: 'Dell', name: 'Precision 3660' },
      { brand: 'HP', name: 'EliteDesk 800 G9' },
      { brand: 'Lenovo', name: 'ThinkCentre M70q Gen 4' },
      { brand: 'Apple', name: 'Mac mini M2' },
    ],
    details: ['16 GB RAM, 512 GB SSD', '32 GB RAM, 1 TB SSD'],
  },
  Monitor: {
    weight: 25,
    loanRate: 0.1,
    models: [
      { brand: 'Dell', name: 'P2423D 24"' },
      { brand: 'Dell', name: 'U2723QE 27" 4K' },
      { brand: 'LG', name: '27UL850 27" 4K' },
      { brand: 'LG', name: '24MP400 24"' },
      { brand: 'Samsung', name: 'S24R350 24"' },
      { brand: 'BenQ', name: 'GW2480 24"' },
    ],
    details: ['USB-C', 'with stand', 'wall mounted'],
  },
  Phone: {
    weight: 20,
    loanRate: 0.6,
    models: [
      { brand: 'Apple', name: 'iPhone 14' },
      { brand: 'Apple', name: 'iPhone 15' },
      { brand: 'Samsung', name: 'Galaxy S23' },
      { brand: 'Samsung', name: 'Galaxy A54' },
      { brand: 'Google', name: 'Pixel 8' },
    ],
    details: ['128 GB', '256 GB'],
  },
  Printer: {
    weight: 8,
    loanRate: 0,
    models: [
      { brand: 'HP', name: 'LaserJet Pro M404dn' },
      { brand: 'HP', name: 'Color LaserJet Pro MFP M479fdw' },
      { brand: 'Brother', name: 'HL-L2350DW' },
      { brand: 'Canon', name: 'imageCLASS MF445dw' },
      { brand: 'Epson', name: 'EcoTank ET-4850' },
    ],
    details: ['duplex', 'networked'],
  },
};

/** Serial number style per brand: a fixed start, then random letters and digits. */
const SERIAL_STYLES: Record<string, { prefix: string; length: number }> = {
  Apple: { prefix: '', length: 10 },
  BenQ: { prefix: 'ET', length: 8 },
  Brother: { prefix: 'U6', length: 8 },
  Canon: { prefix: 'KMF', length: 6 },
  Dell: { prefix: '', length: 7 },
  Epson: { prefix: 'X3', length: 8 },
  Google: { prefix: '', length: 12 },
  HP: { prefix: '5CG', length: 7 },
  LG: { prefix: '30', length: 8 },
  Lenovo: { prefix: 'PF', length: 6 },
  Samsung: { prefix: 'R5', length: 9 },
};

/** Descriptions of the synthetic locations. */
export const LOCATIONS: readonly string[] = [
  'HQ Floor 1',
  'HQ Floor 2',
  'HQ Floor 3',
  'HQ Floor 4',
  'HQ Floor 2, Room 214',
  'HQ Floor 3, Room 305',
  'Reception',
  'Meeting Room A',
  'Meeting Room B',
  'Training Room',
  'Server Room',
  'IT Store Room',
  'Warehouse, Bay 1',
  'Warehouse, Bay 4',
  'Branch Office North',
  'Branch Office South',
];

/** Names of the synthetic employees, who borrow assets. One can hold several. */
export const EMPLOYEES: readonly string[] = [
  'Aisha Rahman',
  'Daniel Tan',
  'Priya Nair',
  'Marcus Lee',
  'Sofia Martinez',
  'Kenji Watanabe',
  'Emily Clarke',
  'Omar Haddad',
  'Mei Ling Wong',
  'Rahul Kumar',
  'Chloe Fischer',
  'Hafiz Ismail',
  'Grace Okafor',
  'Arjun Menon',
  'Nadia Novak',
  'Ethan Lim',
  'Siti Abdullah',
  'Lucas Silva',
  'Hannah Murphy',
  'Wei Jie Ong',
  'Farah Aziz',
  'Thomas Becker',
  'Ananya Iyer',
  'Jason Teo',
  'Laura Rossi',
  'Kwame Mensah',
  'Yuki Sato',
  'Nur Hidayah',
  'Benjamin Ng',
  'Isabella Costa',
];

/** Notes that sometimes end a description. */
const NOTES = [
  'Spare unit',
  'Awaiting repair',
  'Small scratch on the casing',
  'Under warranty until 2027',
  'Out of warranty',
];

const SERIAL_CHARACTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789'; // no I or O

/**
 * Makes `count` assets with distinct serial numbers, in the categories given
 * (only the default ones are used, found by name), each held by one of the
 * locations or employees given. Pass `random` for repeatable data.
 */
export function generateAssets(
  count: number,
  categories: readonly SeedCategory[],
  holders: SeedHolders,
  random: Random = Math.random,
): SeedAsset[] {
  const usable = categories.filter((category) => category.name in PLANS);
  if (usable.length === 0) {
    throw new Error(
      `None of the default categories (${Object.keys(PLANS).join(', ')}) exists.`,
    );
  }
  if (holders.locations.length === 0) {
    throw new Error('There are no locations to put the assets in.');
  }

  const serialNumbers = new Set<string>();
  const assets: SeedAsset[] = [];
  while (assets.length < count) {
    const category = pickWeighted(usable, (c) => PLANS[c.name].weight, random);
    const plan = PLANS[category.name];
    const model = pick(plan.models, random);

    let serialNumber: string;
    do serialNumber = newSerialNumber(model.brand, random);
    while (serialNumbers.has(serialNumber));
    serialNumbers.add(serialNumber);

    const onLoan = random() < plan.loanRate && holders.employees.length > 0;
    assets.push({
      serialNumber,
      categoryId: category.categoryId,
      // Stored in upper case, as the API stores it (the seed skips the DTO).
      brand: model.brand.toUpperCase(),
      ...(onLoan
        ? {
            holderType: HolderType.Employee,
            holderId: pick(holders.employees, random).employeeId,
          }
        : {
            holderType: HolderType.Location,
            holderId: pick(holders.locations, random).locationId,
          }),
      description: describe(model, plan, random),
    });
  }
  return assets;
}

/** SERIAL_STYLES by brand in upper case, as assets store it ("BENQ"). */
const SERIAL_STYLES_BY_BRAND = new Map(
  Object.entries(SERIAL_STYLES).map(([brand, style]) => [
    brand.toUpperCase(),
    style,
  ]),
);

/** A new serial number in the brand's style, whatever the brand's case. */
export function newSerialNumber(
  brand: string,
  random: Random = Math.random,
): string {
  const style = SERIAL_STYLES_BY_BRAND.get(brand.toUpperCase()) ?? {
    prefix: '',
    length: 10,
  };
  let serial = style.prefix;
  for (let i = 0; i < style.length; i++) {
    serial += pick([...SERIAL_CHARACTERS], random);
  }
  return serial;
}

/** A small, repeatable random number generator (mulberry32). */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The model name, often with a detail and sometimes a note; or none at all. */
function describe(
  model: Model,
  plan: CategoryPlan,
  random: Random,
): string | null {
  if (random() < 0.12) return null;
  const parts = [model.name];
  if (random() < 0.6) parts.push(pick(plan.details, random));
  if (random() < 0.15) parts.push(pick(NOTES, random));
  return parts.join(', ');
}

function pick<T>(items: readonly T[], random: Random): T {
  return items[Math.floor(random() * items.length)];
}

function pickWeighted<T>(
  items: readonly T[],
  weight: (item: T) => number,
  random: Random,
): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let roll = random() * total;
  for (const item of items) {
    roll -= weight(item);
    if (roll < 0) return item;
  }
  return items[items.length - 1];
}
