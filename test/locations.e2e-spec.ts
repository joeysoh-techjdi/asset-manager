import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from './create-test-app.js';

describe('Locations (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('starts with no locations', async () => {
    await http().get('/api/locations').expect(200, []);
  });

  it('runs the full create, read, update, delete cycle', async () => {
    const created = await http()
      .post('/api/locations')
      .send({ description: 'HQ Floor 2' })
      .expect(201);
    expect(created.body).toEqual({ locationId: 1, description: 'HQ Floor 2' });
    const url = '/api/locations/1';

    await http()
      .get(url)
      .expect(200, { locationId: 1, description: 'HQ Floor 2' });
    await http()
      .patch(url)
      .send({ description: 'HQ Floor 2, Room 214' })
      .expect(200, { locationId: 1, description: 'HQ Floor 2, Room 214' });

    await http().delete(url).expect(204);
    await http().get(url).expect(404);
    await http().delete(url).expect(404);
    await http().get('/api/locations').expect(200, []);
  });

  it('keeps descriptions unique among locations that are not deleted', async () => {
    const reception = await http()
      .post('/api/locations')
      .send({ description: 'Reception' })
      .expect(201);
    const store = await http()
      .post('/api/locations')
      .send({ description: 'IT Store Room' })
      .expect(201);

    const dup = await http()
      .post('/api/locations')
      .send({ description: 'Reception' })
      .expect(409);
    expect(dup.body.message).toBe('Location Reception already exists');
    await http()
      .patch(`/api/locations/${store.body.locationId}`)
      .send({ description: 'Reception' })
      .expect(409);

    // Once deleted, its description is free again.
    await http()
      .delete(`/api/locations/${reception.body.locationId}`)
      .expect(204);
    await http()
      .post('/api/locations')
      .send({ description: 'Reception' })
      .expect(201);

    const list = await http().get('/api/locations').expect(200);
    expect(
      (list.body as { description: string }[]).map((l) => l.description),
    ).toEqual(['IT Store Room', 'Reception']);
  });

  it('rejects invalid input with 400', async () => {
    await http().post('/api/locations').send({}).expect(400);
    await http().post('/api/locations').send({ description: '' }).expect(400);
    await http()
      .post('/api/locations')
      .send({ description: 'x'.repeat(101) })
      .expect(400);
    await http()
      .post('/api/locations')
      .send({ locationId: 5, description: 'X' })
      .expect(400);
    await http().get('/api/locations/abc').expect(400);
  });

  it('refuses to delete a location that has assets, until they are moved or deleted', async () => {
    const newLocation = async (description: string) =>
      (await http().post('/api/locations').send({ description }).expect(201))
        .body.locationId as number;
    const room = await newLocation('Server Room');
    const bay = await newLocation('Warehouse, Bay 1');
    const url = `/api/locations/${room}`;

    const created: { assetId: number; version: number }[] = [];
    for (const serialNumber of ['SN-RACK-1', 'SN-RACK-2']) {
      const res = await http()
        .post('/api/assets')
        .send({
          serialNumber,
          categoryId: 2,
          brand: 'Dell',
          holderType: 'location',
          holderId: room,
        })
        .expect(201);
      created.push(res.body as { assetId: number; version: number });
    }

    const two = await http().delete(url).expect(409);
    expect(two.body.message).toBe(
      'Location Server Room has 2 assets. Move them to another location or an employee, or delete them, first.',
    );
    expect(
      (await http().get('/api/locations').expect(200)).body.map(
        (l: { description: string }) => l.description,
      ),
    ).toContain('Server Room');

    // An empty location, even one with a neighbouring ID, can go.
    const [first, second] = created;
    await http()
      .patch(`/api/assets/${first.assetId}`)
      .send({ holderType: 'location', holderId: bay, version: first.version })
      .expect(200);
    await http()
      .delete(`/api/assets/${second.assetId}?version=${second.version}`)
      .expect(204);
    await http().delete(url).expect(204);
    await http().delete(`/api/locations/${bay}`).expect(409);
  });
});
