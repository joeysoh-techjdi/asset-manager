import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from './create-test-app.js';

describe('Categories (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('starts with the default categories, sorted by name', async () => {
    const res = await http().get('/api/categories').expect(200);
    expect(res.body).toEqual([
      { code: 'DSK', name: 'Desktop' },
      { code: 'LAP', name: 'Laptop' },
      { code: 'MON', name: 'Monitor' },
      { code: 'PHN', name: 'Phone' },
      { code: 'PRN', name: 'Printer' },
    ]);
  });

  it('runs the full create, read, rename, delete cycle', async () => {
    const created = await http()
      .post('/api/categories')
      .send({ code: 'TST', name: 'Test' })
      .expect(201);
    expect(created.body).toEqual({ code: 'TST', name: 'Test' });

    await http()
      .get('/api/categories/TST')
      .expect(200, { code: 'TST', name: 'Test' });

    const list = await http().get('/api/categories').expect(200);
    expect(list.body).toContainEqual({ code: 'TST', name: 'Test' });

    await http()
      .patch('/api/categories/TST')
      .send({ name: 'Tested' })
      .expect(200, { code: 'TST', name: 'Tested' });

    await http().delete('/api/categories/TST').expect(204);
    await http().get('/api/categories/TST').expect(404);
    await http().delete('/api/categories/TST').expect(404);
  });

  it('stores a lowercase code in uppercase', async () => {
    const res = await http()
      .post('/api/categories')
      .send({ code: ' tst ', name: 'Lowercase test' })
      .expect(201);
    expect(res.body.code).toBe('TST');

    // The code in the URL is not case-sensitive either.
    await http().get('/api/categories/tst').expect(200);
    await http().delete('/api/categories/tst').expect(204);
  });

  it.each(['T', 'TS-1', 'ABCDEFGHIJK', '', 42])(
    'rejects the invalid code %j with 400',
    async (code) => {
      await http()
        .post('/api/categories')
        .send({ code, name: 'Invalid' })
        .expect(400);
    },
  );

  it('rejects a missing or too long name with 400', async () => {
    await http().post('/api/categories').send({ code: 'TST' }).expect(400);
    await http()
      .post('/api/categories')
      .send({ code: 'TST', name: 'x'.repeat(51) })
      .expect(400);
  });

  it('rejects a duplicate code or name with 409', async () => {
    const dupCode = await http()
      .post('/api/categories')
      .send({ code: 'lap', name: 'Another laptop' })
      .expect(409);
    expect(dupCode.body.message).toBe('Category code LAP already exists');

    const dupName = await http()
      .post('/api/categories')
      .send({ code: 'NEW', name: 'Laptop' })
      .expect(409);
    expect(dupName.body.message).toBe('Category name Laptop already exists');
  });

  it('rejects a PATCH that sends code with 400', async () => {
    const res = await http()
      .patch('/api/categories/LAP')
      .send({ code: 'NEW', name: 'Notebook' })
      .expect(400);
    expect(res.body.message).toContain('property code should not exist');

    await http()
      .get('/api/categories/LAP')
      .expect(200, { code: 'LAP', name: 'Laptop' });
  });

  it('rejects a PATCH with a null name with 400', async () => {
    await http().patch('/api/categories/LAP').send({ name: null }).expect(400);
  });

  it('rejects a PATCH to a name already in use with 409', async () => {
    await http()
      .patch('/api/categories/LAP')
      .send({ name: 'Desktop' })
      .expect(409);
  });

  it('returns 404 for an unknown code', async () => {
    await http().get('/api/categories/NOPE').expect(404);
    await http().patch('/api/categories/NOPE').send({ name: 'X' }).expect(404);
    await http().delete('/api/categories/NOPE').expect(404);
  });
});
