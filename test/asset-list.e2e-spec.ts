import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from './create-test-app.js';

// GET /api/assets with sort, order, page and pageSize. Its own file, and so its
// own database: the totals count every asset in it.

/** The default categories' IDs. */
const CATEGORY = { Laptop: 1, Desktop: 2, Monitor: 3, Phone: 4, Printer: 5 };

describe('Listing assets (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  /** The serial numbers of a response's assets, in order. */
  const serials = (body: { serialNumber: string }[]) =>
    body.map((asset) => asset.serialNumber);

  /** GET /api/assets with this query string: the serial numbers and the total. */
  const list = async (query = '') => {
    const res = await http().get(`/api/assets${query}`).expect(200);
    return {
      serials: serials(res.body as { serialNumber: string }[]),
      total: res.headers['x-total-count'],
      body: res.body as Record<string, unknown>[],
    };
  };

  beforeAll(async () => {
    app = await createTestApp();
    const location = await http()
      .post('/api/locations')
      .send({ description: 'HQ' })
      .expect(201);
    // A category named in lower case, to sort among the others.
    const keyboard = await http()
      .post('/api/categories')
      .send({ name: 'keyboard' })
      .expect(201);

    // Created in this order, so A1 has the lowest asset ID. "acme" and "dell"
    // are in lower case; "Dell" and "dell" tie when case is ignored.
    const assets: [string, number, string][] = [
      ['A1', CATEGORY.Laptop, 'Dell'],
      ['A2', CATEGORY.Monitor, 'acme'],
      ['A3', CATEGORY.Desktop, 'HP'],
      ['A4', CATEGORY.Laptop, 'Apple'],
      ['A5', CATEGORY.Phone, 'dell'],
      ['A6', CATEGORY.Printer, 'Brother'],
      ['A7', keyboard.body.categoryId as number, 'Logitech'],
    ];
    for (const [serialNumber, categoryId, brand] of assets) {
      await http()
        .post('/api/assets')
        .send({
          serialNumber,
          categoryId,
          brand,
          holderType: 'location',
          holderId: location.body.locationId,
        })
        .expect(201);
    }
    // A deleted asset: never listed, never counted.
    const deleted = await http()
      .post('/api/assets')
      .send({
        serialNumber: 'GONE',
        categoryId: CATEGORY.Laptop,
        brand: 'Acer',
        holderType: 'location',
        holderId: location.body.locationId,
      })
      .expect(201);
    await http()
      .delete(`/api/assets/${deleted.body.assetId}?version=1`)
      .expect(204);
  });

  afterAll(async () => {
    await app.close();
  });

  it('lists every asset by ID, with the total in X-Total-Count', async () => {
    const all = await list();
    expect(all.serials).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7']);
    expect(all.total).toBe('7');
    // Each with its category and holder, as from GET /api/assets/:assetId.
    expect(all.body[0]).toMatchObject({
      category: { categoryId: CATEGORY.Laptop, name: 'Laptop' },
      holderName: 'HQ',
    });
    expect(all.body[0]).not.toHaveProperty('deletedAt');

    expect((await list('?order=desc')).serials).toEqual([
      'A7',
      'A6',
      'A5',
      'A4',
      'A3',
      'A2',
      'A1',
    ]);
  });

  it('sorts by brand, ignoring case, with ties in ID order', async () => {
    expect((await list('?sort=brand')).serials).toEqual([
      'A2', // acme
      'A4', // Apple
      'A6', // Brother
      'A1', // Dell
      'A5', // dell
      'A3', // HP
      'A7', // Logitech
    ]);
    expect((await list('?sort=brand&order=desc')).serials).toEqual([
      'A7',
      'A3',
      'A1', // the tie stays in ID order
      'A5',
      'A6',
      'A4',
      'A2',
    ]);
  });

  it("sorts by the category's name, ignoring case, with ties in ID order", async () => {
    expect((await list('?sort=category&order=asc')).serials).toEqual([
      'A3', // Desktop
      'A7', // keyboard
      'A1', // Laptop
      'A4', // Laptop
      'A2', // Monitor
      'A5', // Phone
      'A6', // Printer
    ]);
    expect((await list('?sort=category&order=desc')).serials).toEqual([
      'A6',
      'A5',
      'A2',
      'A1',
      'A4',
      'A7',
      'A3',
    ]);
  });

  it('serves one page at a time, with the total of every page', async () => {
    const first = await list('?pageSize=3');
    expect(first.serials).toEqual(['A1', 'A2', 'A3']);
    expect(first.total).toBe('7');

    expect((await list('?pageSize=3&page=2')).serials).toEqual([
      'A4',
      'A5',
      'A6',
    ]);
    expect((await list('?pageSize=3&page=3')).serials).toEqual(['A7']);

    // Past the last page: nothing, but still the total.
    const past = await list('?pageSize=3&page=4');
    expect(past.serials).toEqual([]);
    expect(past.total).toBe('7');
  });

  it('sorts first, then pages', async () => {
    const page = await list('?sort=brand&pageSize=3&page=2');
    expect(page.serials).toEqual(['A1', 'A5', 'A3']); // Dell, dell, HP
    expect(page.total).toBe('7');
    expect(
      (await list('?sort=category&order=desc&pageSize=2&page=4')).serials,
    ).toEqual(['A3']);
  });

  it('rejects a bad query with 400', async () => {
    const rejected = async (query: string) =>
      (await http().get(`/api/assets${query}`).expect(400)).body.message;

    expect(await rejected('?sort=serialNumber')).toEqual([
      expect.stringContaining('sort must be one of'),
    ]);
    expect(await rejected('?order=up')).toEqual([
      expect.stringContaining('order must be one of'),
    ]);
    for (const pageSize of ['0', '101', '1.5', 'ten', '']) {
      await http().get(`/api/assets?pageSize=${pageSize}`).expect(400);
    }
    for (const page of ['0', '-1', '2.5', 'two']) {
      await http().get(`/api/assets?pageSize=10&page=${page}`).expect(400);
    }
    expect(await rejected('?page=2')).toBe('page needs pageSize');
    expect(await rejected('?limit=10')).toEqual([
      'property limit should not exist',
    ]);
  });
});
