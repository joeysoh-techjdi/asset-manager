import type { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { vi } from 'vitest';
import { Asset } from '../src/assets/entities/asset.entity.js';
import { createTestApp } from './create-test-app.js';

const newAsset = (overrides: Record<string, unknown> = {}) => ({
  serialNumber: 'SN-001',
  categoryCode: 'LAP',
  description: 'Latitude 7440',
  brand: 'Dell',
  location: 'HQ Floor 2',
  ...overrides,
});

describe('Assets (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  /** Reads the row straight from the database, deleted or not. */
  const rawRow = async (assetId: number) => {
    const rows: {
      location: string;
      version: number;
      deletedAt: string | null;
    }[] = await app
      .get(DataSource)
      .query(
        'SELECT location, version, deletedAt FROM assets WHERE assetId = ?',
        [assetId],
      );
    return rows[0];
  };

  const createAsset = async (overrides: Record<string, unknown> = {}) => {
    const res = await http()
      .post('/api/assets')
      .send(newAsset(overrides))
      .expect(201);
    return res.body as { assetId: number; version: number };
  };

  /** Deletes an asset at whatever version it is now (for cleanup). */
  const removeAsset = async (assetId: number) => {
    const { body } = await http().get(`/api/assets/${assetId}`).expect(200);
    await http()
      .delete(`/api/assets/${assetId}?version=${body.version}`)
      .expect(204);
  };

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves the web page at /', async () => {
    const res = await http().get('/').expect(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('<title>Asset Management</title>');

    await http().get('/app.js').expect(200);
    await http().get('/styles.css').expect(200);
  });

  it('starts with no assets', async () => {
    await http().get('/api/assets').expect(200, []);
  });

  it('runs the full create, read, update, delete cycle', async () => {
    const created = await http()
      .post('/api/assets')
      .send(newAsset({ categoryCode: 'lap' }))
      .expect(201);
    const assetId = created.body.assetId as number;
    expect(created.body).toMatchObject({
      assetId: expect.any(Number),
      serialNumber: 'SN-001',
      categoryCode: 'LAP',
      category: { code: 'LAP', name: 'Laptop' },
      description: 'Latitude 7440',
      brand: 'Dell',
      location: 'HQ Floor 2',
      version: 1,
    });
    expect(created.body).not.toHaveProperty('deletedAt');
    expect(new Date(created.body.createdAt).toString()).not.toBe(
      'Invalid Date',
    );
    expect(new Date(created.body.updatedAt).toString()).not.toBe(
      'Invalid Date',
    );

    const one = await http().get(`/api/assets/${assetId}`).expect(200);
    expect(one.body.category).toEqual({ code: 'LAP', name: 'Laptop' });
    expect(one.body.version).toBe(1);

    const list = await http().get('/api/assets').expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].category).toEqual({ code: 'LAP', name: 'Laptop' });

    // Only the fields that are sent change, and the version goes up by 1.
    const moved = await http()
      .patch(`/api/assets/${assetId}`)
      .send({ location: 'Warehouse', version: 1 })
      .expect(200);
    expect(moved.body).toMatchObject({
      serialNumber: 'SN-001',
      categoryCode: 'LAP',
      description: 'Latitude 7440',
      brand: 'Dell',
      location: 'Warehouse',
      version: 2,
    });

    const recategorised = await http()
      .patch(`/api/assets/${assetId}`)
      .send({ categoryCode: 'mon', version: 2 })
      .expect(200);
    expect(recategorised.body.categoryCode).toBe('MON');
    expect(recategorised.body.category).toEqual({
      code: 'MON',
      name: 'Monitor',
    });
    expect(recategorised.body.version).toBe(3);

    const cleared = await http()
      .patch(`/api/assets/${assetId}`)
      .send({ description: null, version: 3 })
      .expect(200);
    expect(cleared.body.description).toBeNull();
    expect(cleared.body.version).toBe(4);

    await http().delete(`/api/assets/${assetId}?version=4`).expect(204);
    await http().get(`/api/assets/${assetId}`).expect(404);
    await http().delete(`/api/assets/${assetId}?version=4`).expect(404);
  });

  describe('soft delete', () => {
    it('keeps the row, marked deleted, and hides it from the API', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-SOFT' });

      await http().delete(`/api/assets/${assetId}?version=1`).expect(204);

      const row = await rawRow(assetId);
      expect(row).toBeDefined();
      expect(row.deletedAt).not.toBeNull();

      await http().get(`/api/assets/${assetId}`).expect(404);
      const list = await http().get('/api/assets').expect(200);
      expect(
        (list.body as { assetId: number }[]).map((a) => a.assetId),
      ).not.toContain(assetId);
    });

    it('answers 404 to updating or deleting a deleted asset', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-GONE' });
      await http().delete(`/api/assets/${assetId}?version=1`).expect(204);
      const { version } = await rawRow(assetId);

      await http()
        .patch(`/api/assets/${assetId}`)
        .send({ location: 'Warehouse', version })
        .expect(404);
      await http()
        .delete(`/api/assets/${assetId}?version=${version}`)
        .expect(404);
    });

    it('the UPDATE statement itself skips a deleted asset', async () => {
      // The asset is deleted between the service's check and its UPDATE. The
      // check is made to see the asset as it was just before the delete (at
      // the row's current version, so only `deletedAt IS NULL` in the
      // UPDATE's WHERE can stop it).
      const { assetId } = await createAsset({ serialNumber: 'SN-DEL-RACE' });
      const { body: snapshot } = await http()
        .get(`/api/assets/${assetId}`)
        .expect(200);
      await http().delete(`/api/assets/${assetId}?version=1`).expect(204);
      const deleted = await rawRow(assetId);
      expect(deleted.deletedAt).not.toBeNull();

      const repo = app.get<Repository<Asset>>(getRepositoryToken(Asset));
      const check = vi
        .spyOn(repo, 'findOneBy')
        .mockResolvedValueOnce({ ...snapshot, version: deleted.version });
      try {
        await http()
          .patch(`/api/assets/${assetId}`)
          .send({ location: 'Changed after delete', version: deleted.version })
          .expect(404);
        expect(check).toHaveBeenCalled(); // the request did get past the check
      } finally {
        check.mockRestore();
      }

      // The deleted row was not touched.
      expect(await rawRow(assetId)).toEqual(deleted);
    });

    it('lets a deleted asset’s serial number be used again', async () => {
      const first = await createAsset({ serialNumber: 'SN-REUSE' });
      await http().delete(`/api/assets/${first.assetId}?version=1`).expect(204);

      const second = await createAsset({ serialNumber: 'SN-REUSE' });
      expect(second.assetId).not.toBe(first.assetId);

      // ...but only once: the new asset holds it now.
      await http()
        .post('/api/assets')
        .send(newAsset({ serialNumber: 'SN-REUSE' }))
        .expect(409);
      await removeAsset(second.assetId);
    });

    it('keeps a category in use while deleted assets point to it', async () => {
      const { assetId } = await createAsset({
        serialNumber: 'SN-INUSE',
        categoryCode: 'PRN',
      });

      const inUse = await http().delete('/api/categories/PRN').expect(409);
      expect(inUse.body.message).toBe('Category PRN is used by 1 asset');

      await removeAsset(assetId);

      const stillInUse = await http().delete('/api/categories/PRN').expect(409);
      expect(stillInUse.body.message).toBe(
        'Category PRN is used by 1 deleted asset',
      );
    });
  });

  describe('version check on update', () => {
    it('rejects a PATCH without a valid version with 400', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-NOVER' });
      const url = `/api/assets/${assetId}`;

      const missing = await http()
        .patch(url)
        .send({ location: 'Warehouse' })
        .expect(400);
      expect(missing.body.message).toContain(
        'version must be an integer number',
      );
      await http().patch(url).send({ location: 'X', version: '1' }).expect(400);
      await http().patch(url).send({ location: 'X', version: 0 }).expect(400);
      await http()
        .patch(url)
        .send({ location: 'X', version: null })
        .expect(400);

      await removeAsset(assetId);
    });

    it('rejects an update based on a stale version with 409', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-RACE' });
      const url = `/api/assets/${assetId}`;

      // Two people open the asset at version 1. The first one saves.
      await http()
        .patch(url)
        .send({ location: 'Floor 1', version: 1 })
        .expect(200);

      // The second one saves on top of version 1: rejected, nothing changes.
      const stale = await http()
        .patch(url)
        .send({ location: 'Floor 9', version: 1 })
        .expect(409);
      expect(stale.body).toEqual({
        statusCode: 409,
        error: 'Conflict',
        currentVersion: 2,
        message:
          `Asset ${assetId} has been updated by someone else: you sent version 1, ` +
          'but it is now at version 2. Reload it and try again.',
      });
      const current = await http().get(url).expect(200);
      expect(current.body).toMatchObject({ location: 'Floor 1', version: 2 });

      // After reloading, they save on top of version 2: accepted.
      const retried = await http()
        .patch(url)
        .send({ location: 'Floor 9', version: 2 })
        .expect(200);
      expect(retried.body).toMatchObject({ location: 'Floor 9', version: 3 });

      await removeAsset(assetId);
    });

    it('leaves the version alone when nothing changes', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-NOOP' });

      const res = await http()
        .patch(`/api/assets/${assetId}`)
        .send({ version: 1 })
        .expect(200);
      expect(res.body.version).toBe(1);

      await removeAsset(assetId);
    });
  });

  describe('version check on delete', () => {
    it('rejects a DELETE without a valid version with 400', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-DEL-NOVER' });
      const url = `/api/assets/${assetId}`;

      const missing = await http().delete(url).expect(400);
      expect(missing.body.message).toContain(
        'version must be an integer number',
      );
      await http().delete(`${url}?version=abc`).expect(400);
      await http().delete(`${url}?version=1.5`).expect(400);
      await http().delete(`${url}?version=0`).expect(400);
      await http().delete(`${url}?version=1&force=true`).expect(400);

      // None of these deleted it.
      await http().get(url).expect(200);
      await removeAsset(assetId);
    });

    it('rejects a delete based on a stale version with 409, saying it has been updated', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-DEL-STALE' });
      const url = `/api/assets/${assetId}`;

      // Someone updates the asset after it was loaded at version 1.
      await http()
        .patch(url)
        .send({ location: 'Moved', version: 1 })
        .expect(200);

      const stale = await http().delete(`${url}?version=1`).expect(409);
      expect(stale.body).toEqual({
        statusCode: 409,
        error: 'Conflict',
        currentVersion: 2,
        message:
          `Asset ${assetId} has been updated by someone else: you sent version 1, ` +
          'but it is now at version 2. It was not deleted. ' +
          'Reload it and check it before deleting it.',
      });

      // It was not deleted.
      await http().get(url).expect(200);
      expect((await rawRow(assetId)).deletedAt).toBeNull();

      // At the current version, the delete goes through.
      await http().delete(`${url}?version=2`).expect(204);
      await http().get(url).expect(404);
    });
  });

  it('creates an asset without a description', async () => {
    const res = await http()
      .post('/api/assets')
      .send(newAsset({ serialNumber: 'SN-NODESC', description: undefined }))
      .expect(201);
    expect(res.body.description).toBeNull();
    await removeAsset(res.body.assetId);
  });

  it('rejects an unknown categoryCode with 400', async () => {
    const res = await http()
      .post('/api/assets')
      .send(newAsset({ serialNumber: 'SN-BADCAT', categoryCode: 'XYZ' }))
      .expect(400);
    expect(res.body.message).toBe('Category XYZ does not exist');
  });

  it('rejects a missing required field with 400', async () => {
    const res = await http()
      .post('/api/assets')
      .send(newAsset({ brand: undefined }))
      .expect(400);
    expect(res.body.message).toContain('brand should not be empty');
  });

  it('rejects an unknown field, including assetId and version, with 400', async () => {
    const res = await http()
      .post('/api/assets')
      .send(newAsset({ assetId: 99, version: 5 }))
      .expect(400);
    expect(res.body.message).toContain('property assetId should not exist');
    expect(res.body.message).toContain('property version should not exist');
  });

  it('rejects a duplicate serial number with 409', async () => {
    const first = await createAsset({ serialNumber: 'SN-DUP' });
    const second = await createAsset({ serialNumber: 'SN-OTHER' });

    const dup = await http()
      .post('/api/assets')
      .send(newAsset({ serialNumber: 'SN-DUP' }))
      .expect(409);
    expect(dup.body.message).toBe('Serial number SN-DUP already exists');
    expect(dup.body).not.toHaveProperty('currentVersion');

    await http()
      .patch(`/api/assets/${second.assetId}`)
      .send({ serialNumber: 'SN-DUP', version: 1 })
      .expect(409);

    await removeAsset(first.assetId);
    await removeAsset(second.assetId);
  });

  it('rejects invalid PATCH bodies with 400', async () => {
    const { assetId } = await createAsset({ serialNumber: 'SN-PATCH' });
    const url = `/api/assets/${assetId}`;

    await http()
      .patch(url)
      .send({ categoryCode: 'XYZ', version: 1 })
      .expect(400);
    await http()
      .patch(url)
      .send({ serialNumber: null, version: 1 })
      .expect(400);
    await http().patch(url).send({ brand: '', version: 1 }).expect(400);
    await http().patch(url).send({ assetId: 5, version: 1 }).expect(400);

    await removeAsset(assetId);
  });

  it('rejects a non-numeric ID with 400 and an unknown ID with 404', async () => {
    await http().get('/api/assets/abc').expect(400);
    await http().get('/api/assets/9999').expect(404);
    await http()
      .patch('/api/assets/9999')
      .send({ brand: 'X', version: 1 })
      .expect(404);
    await http().delete('/api/assets/9999?version=1').expect(404);
  });
});
