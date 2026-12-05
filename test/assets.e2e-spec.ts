import type { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource, Repository, UpdateQueryBuilder } from 'typeorm';
import { vi } from 'vitest';
import { Asset } from '../src/assets/entities/asset.entity.js';
import { createTestApp } from './create-test-app.js';

/** The default categories' IDs. */
const LAPTOP = 1;
const MONITOR = 3;

describe('Assets (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  /** IDs of the holders made in beforeAll. */
  let floor2: number;
  let warehouse: number;
  let daniel: number;

  const newAsset = (overrides: Record<string, unknown> = {}) => ({
    serialNumber: 'SN-001',
    categoryId: LAPTOP,
    description: 'Latitude 7440',
    brand: 'Dell',
    holderType: 'location',
    holderId: floor2,
    ...overrides,
  });

  /** Reads the row straight from the database, deleted or not. */
  const rawRow = async (assetId: number) => {
    const rows: {
      brand: string;
      version: number;
      deletedAt: string | null;
    }[] = await app
      .get(DataSource)
      .query('SELECT brand, version, deletedAt FROM assets WHERE assetId = ?', [
        assetId,
      ]);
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

  const createLocation = async (description: string): Promise<number> => {
    const res = await http()
      .post('/api/locations')
      .send({ description })
      .expect(201);
    return res.body.locationId as number;
  };

  const createEmployee = async (name: string): Promise<number> => {
    const res = await http().post('/api/employees').send({ name }).expect(201);
    return res.body.employeeId as number;
  };

  beforeAll(async () => {
    app = await createTestApp();
    floor2 = await createLocation('HQ Floor 2');
    warehouse = await createLocation('Warehouse');
    daniel = await createEmployee('Daniel Tan');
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
      .send(newAsset())
      .expect(201);
    const assetId = created.body.assetId as number;
    expect(created.body).toMatchObject({
      assetId: expect.any(Number),
      serialNumber: 'SN-001',
      categoryId: LAPTOP,
      category: { categoryId: LAPTOP, name: 'Laptop' },
      description: 'Latitude 7440',
      brand: 'DELL', // sent as Dell: stored in upper case
      holderType: 'location',
      holderId: floor2,
      holderName: 'HQ Floor 2',
      version: 1,
    });
    expect(created.body).not.toHaveProperty('deletedAt');
    expect(created.body).not.toHaveProperty('location');
    expect(new Date(created.body.createdAt).toString()).not.toBe(
      'Invalid Date',
    );
    expect(new Date(created.body.updatedAt).toString()).not.toBe(
      'Invalid Date',
    );

    const one = await http().get(`/api/assets/${assetId}`).expect(200);
    expect(one.body.category).toEqual({ categoryId: LAPTOP, name: 'Laptop' });
    expect(one.body.holderName).toBe('HQ Floor 2');
    expect(one.body.version).toBe(1);

    const list = await http().get('/api/assets').expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      category: { categoryId: LAPTOP, name: 'Laptop' },
      holderName: 'HQ Floor 2',
    });

    // Only the fields that are sent change, and the version goes up by 1.
    const moved = await http()
      .patch(`/api/assets/${assetId}`)
      .send({ holderType: 'location', holderId: warehouse, version: 1 })
      .expect(200);
    expect(moved.body).toMatchObject({
      serialNumber: 'SN-001',
      categoryId: LAPTOP,
      description: 'Latitude 7440',
      brand: 'DELL',
      holderType: 'location',
      holderId: warehouse,
      holderName: 'Warehouse',
      version: 2,
    });

    const recategorised = await http()
      .patch(`/api/assets/${assetId}`)
      .send({ categoryId: MONITOR, version: 2 })
      .expect(200);
    expect(recategorised.body.categoryId).toBe(MONITOR);
    expect(recategorised.body.category).toEqual({
      categoryId: MONITOR,
      name: 'Monitor',
    });
    expect(recategorised.body.holderName).toBe('Warehouse');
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

  describe('holder', () => {
    it('lends an asset to an employee, and brings it back to a location', async () => {
      const { assetId } = await createAsset({
        serialNumber: 'SN-LOAN',
        holderType: 'employee',
        holderId: daniel,
      });
      const url = `/api/assets/${assetId}`;
      expect((await http().get(url).expect(200)).body).toMatchObject({
        holderType: 'employee',
        holderId: daniel,
        holderName: 'Daniel Tan',
      });

      const back = await http()
        .patch(url)
        .send({ holderType: 'location', holderId: floor2, version: 1 })
        .expect(200);
      expect(back.body).toMatchObject({
        holderType: 'location',
        holderId: floor2,
        holderName: 'HQ Floor 2',
        version: 2,
      });

      await removeAsset(assetId);
    });

    it('tells an employee and a location with the same ID apart', async () => {
      // The IDs come from two tables, so one number can be both. (There are
      // more locations than employees so far.)
      const sameId = await createLocation('Same ID place');
      let employeeId = 0;
      while (employeeId < sameId) {
        employeeId = await createEmployee('Same ID person');
      }
      expect(employeeId).toBe(sameId);

      const atLocation = await createAsset({
        serialNumber: 'SN-SAME-L',
        holderType: 'location',
        holderId: sameId,
      });
      const withEmployee = await createAsset({
        serialNumber: 'SN-SAME-E',
        holderType: 'employee',
        holderId: sameId,
      });
      const names = async (assetId: number) =>
        (await http().get(`/api/assets/${assetId}`).expect(200)).body
          .holderName as string;
      expect(await names(atLocation.assetId)).toBe('Same ID place');
      expect(await names(withEmployee.assetId)).toBe('Same ID person');

      await removeAsset(atLocation.assetId);
      await removeAsset(withEmployee.assetId);
    });

    it("shows the holder's current name after it is renamed", async () => {
      const employeeId = await createEmployee('Old Name');
      const { assetId } = await createAsset({
        serialNumber: 'SN-RENAME',
        holderType: 'employee',
        holderId: employeeId,
      });

      await http()
        .patch(`/api/employees/${employeeId}`)
        .send({ name: 'New Name' })
        .expect(200);
      const asset = await http().get(`/api/assets/${assetId}`).expect(200);
      expect(asset.body.holderName).toBe('New Name');
      expect(asset.body.version).toBe(1); // the asset itself did not change

      await removeAsset(assetId);
    });

    it('rejects an unknown or deleted holder with 400', async () => {
      const unknown = await http()
        .post('/api/assets')
        .send(newAsset({ serialNumber: 'SN-BADH', holderId: 9999 }))
        .expect(400);
      expect(unknown.body.message).toBe('Location 9999 does not exist');

      const unknownEmployee = await http()
        .post('/api/assets')
        .send(
          newAsset({
            serialNumber: 'SN-BADH',
            holderType: 'employee',
            holderId: 9999,
          }),
        )
        .expect(400);
      expect(unknownEmployee.body.message).toBe('Employee 9999 does not exist');

      const gone = await createEmployee('Left Company');
      await http().delete(`/api/employees/${gone}`).expect(204);
      const deleted = await http()
        .post('/api/assets')
        .send(
          newAsset({
            serialNumber: 'SN-BADH',
            holderType: 'employee',
            holderId: gone,
          }),
        )
        .expect(400);
      expect(deleted.body.message).toBe(
        'Employee Left Company has been deleted',
      );

      const { assetId } = await createAsset({ serialNumber: 'SN-MOVE-BAD' });
      const move = await http()
        .patch(`/api/assets/${assetId}`)
        .send({ holderType: 'employee', holderId: gone, version: 1 })
        .expect(400);
      expect(move.body.message).toBe('Employee Left Company has been deleted');
      await removeAsset(assetId);
    });

    it('rejects a missing or invalid holderType or holderId with 400', async () => {
      for (const holder of [
        { holderType: undefined },
        { holderId: undefined },
        { holderType: 'room' },
        { holderType: null },
        { holderId: '1' },
        { holderId: 0 },
        { holderId: 1.5 },
      ]) {
        await http()
          .post('/api/assets')
          .send(newAsset({ serialNumber: 'SN-BADH', ...holder }))
          .expect(400);
      }
      const room = await http()
        .post('/api/assets')
        .send(newAsset({ serialNumber: 'SN-BADH', holderType: 'room' }))
        .expect(400);
      expect(room.body.message).toContain(
        'holderType must be one of the following values: employee, location',
      );

      // The old free-text location is gone, and so is writing the name.
      const location = await http()
        .post('/api/assets')
        .send(newAsset({ serialNumber: 'SN-BADH', location: 'HQ' }))
        .expect(400);
      expect(location.body.message).toContain(
        'property location should not exist',
      );
      await http()
        .post('/api/assets')
        .send(newAsset({ serialNumber: 'SN-BADH', holderName: 'HQ' }))
        .expect(400);
    });

    it('takes holderType and holderId only together in a PATCH', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-PAIR' });
      const url = `/api/assets/${assetId}`;

      for (const half of [{ holderType: 'employee' }, { holderId: daniel }]) {
        const res = await http()
          .patch(url)
          .send({ ...half, version: 1 })
          .expect(400);
        expect(res.body.message).toBe(
          'Send holderType and holderId together, or neither',
        );
      }
      expect((await http().get(url).expect(200)).body.version).toBe(1);

      await removeAsset(assetId);
    });
  });

  // Another request deletes the category or holder just before the asset's
  // INSERT or UPDATE runs: after every earlier step of the save. The write
  // checks them in the same statement, so it saves nothing, and the answer
  // names what was deleted.
  describe('a category or holder deleted during a save', () => {
    const repo = () => app.get<Repository<Asset>>(getRepositoryToken(Asset));

    /** Runs `first` just before the INSERT of the next created asset. */
    const beforeInsert = (first: () => Promise<unknown>) => {
      const insert = repo().query.bind(repo());
      return vi
        .spyOn(repo(), 'query')
        .mockImplementationOnce(async (sql: string, values?: unknown[]) => {
          await first();
          return insert(sql, values);
        });
    };

    /** Runs `first` just before the next UPDATE of an asset. */
    const beforeUpdate = (first: () => Promise<unknown>) => {
      // The original, kept to be called on the builder (`this`) below.
      // eslint-disable-next-line @typescript-eslint/unbound-method
      const execute = UpdateQueryBuilder.prototype.execute;
      return vi
        .spyOn(UpdateQueryBuilder.prototype, 'execute')
        .mockImplementationOnce(async function (
          this: UpdateQueryBuilder<Asset>,
        ) {
          await first();
          return execute.call(this);
        });
    };

    const newEmployee = async (name: string) =>
      (await http().post('/api/employees').send({ name }).expect(201)).body
        .employeeId as number;
    const newCategory = async (name: string) =>
      (await http().post('/api/categories').send({ name }).expect(201)).body
        .categoryId as number;
    const countSerial = async (serialNumber: string) =>
      (
        await app
          .get(DataSource)
          .query('SELECT 1 FROM assets WHERE serialNumber = ?', [serialNumber])
      ).length as number;

    it('does not create an asset whose employee was just deleted', async () => {
      const employeeId = await newEmployee('Leaving Today');
      const spy = beforeInsert(() =>
        http().delete(`/api/employees/${employeeId}`).expect(204),
      );
      try {
        const res = await http()
          .post('/api/assets')
          .send(
            newAsset({
              serialNumber: 'SN-RACE-1',
              holderType: 'employee',
              holderId: employeeId,
            }),
          )
          .expect(400);
        expect(res.body.message).toBe(
          'Employee Leaving Today has been deleted',
        );
        expect(spy).toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
      expect(await countSerial('SN-RACE-1')).toBe(0);
    });

    it('does not create an asset whose category was just deleted', async () => {
      const categoryId = await newCategory('Scanner');
      const spy = beforeInsert(() =>
        http().delete(`/api/categories/${categoryId}`).expect(204),
      );
      try {
        const res = await http()
          .post('/api/assets')
          .send(newAsset({ serialNumber: 'SN-RACE-2', categoryId }))
          .expect(400);
        expect(res.body.message).toBe('Category Scanner has been deleted');
      } finally {
        spy.mockRestore();
      }
      expect(await countSerial('SN-RACE-2')).toBe(0);
    });

    it('does not move an asset to an employee who was just deleted', async () => {
      const employeeId = await newEmployee('Leaving Tomorrow');
      const { assetId } = await createAsset({ serialNumber: 'SN-RACE-3' });
      const before = await rawRow(assetId);
      const spy = beforeUpdate(() =>
        http().delete(`/api/employees/${employeeId}`).expect(204),
      );
      try {
        const res = await http()
          .patch(`/api/assets/${assetId}`)
          .send({ holderType: 'employee', holderId: employeeId, version: 1 })
          .expect(400);
        expect(res.body.message).toBe(
          'Employee Leaving Tomorrow has been deleted',
        );
        expect(spy).toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
      // Not moved, and still at version 1.
      expect(await rawRow(assetId)).toEqual(before);
      await http()
        .get(`/api/assets/${assetId}`)
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({ holderType: 'location', version: 1 }),
        );
      await removeAsset(assetId);
    });

    it('does not give an asset a category that was just deleted, or one that does not exist', async () => {
      const categoryId = await newCategory('Projector');
      const { assetId } = await createAsset({ serialNumber: 'SN-RACE-4' });
      const spy = beforeUpdate(() =>
        http().delete(`/api/categories/${categoryId}`).expect(204),
      );
      try {
        const res = await http()
          .patch(`/api/assets/${assetId}`)
          .send({ categoryId, version: 1 })
          .expect(400);
        expect(res.body.message).toBe('Category Projector has been deleted');
      } finally {
        spy.mockRestore();
      }
      const unknown = await http()
        .patch(`/api/assets/${assetId}`)
        .send({ categoryId: 9999, version: 1 })
        .expect(400);
      expect(unknown.body.message).toBe('Category 9999 does not exist');
      await http()
        .get(`/api/assets/${assetId}`)
        .expect(200)
        .expect((r) =>
          expect(r.body).toMatchObject({ categoryId: LAPTOP, version: 1 }),
        );
      await removeAsset(assetId);
    });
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
        .send({ brand: 'HP', version })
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
          .send({ brand: 'Changed after delete', version: deleted.version })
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
  });

  describe('version check on update', () => {
    it('rejects a PATCH without a valid version with 400', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-NOVER' });
      const url = `/api/assets/${assetId}`;

      const missing = await http().patch(url).send({ brand: 'HP' }).expect(400);
      expect(missing.body.message).toContain(
        'version must be an integer number',
      );
      await http().patch(url).send({ brand: 'X', version: '1' }).expect(400);
      await http().patch(url).send({ brand: 'X', version: 0 }).expect(400);
      await http().patch(url).send({ brand: 'X', version: null }).expect(400);

      await removeAsset(assetId);
    });

    it('rejects an update based on a stale version with 409', async () => {
      const { assetId } = await createAsset({ serialNumber: 'SN-RACE' });
      const url = `/api/assets/${assetId}`;

      // Two people open the asset at version 1. The first one saves.
      await http().patch(url).send({ brand: 'HP', version: 1 }).expect(200);

      // The second one saves on top of version 1: rejected, nothing changes.
      const stale = await http()
        .patch(url)
        .send({ brand: 'Lenovo', version: 1 })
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
      expect(current.body).toMatchObject({ brand: 'HP', version: 2 });

      // After reloading, they save on top of version 2: accepted.
      const retried = await http()
        .patch(url)
        .send({ brand: 'Lenovo', version: 2 })
        .expect(200);
      expect(retried.body).toMatchObject({ brand: 'LENOVO', version: 3 });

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
        .send({ holderType: 'location', holderId: warehouse, version: 1 })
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

  it('rejects an unknown or non-numeric categoryId with 400', async () => {
    const res = await http()
      .post('/api/assets')
      .send(newAsset({ serialNumber: 'SN-BADCAT', categoryId: 999 }))
      .expect(400);
    expect(res.body.message).toBe('Category 999 does not exist');

    for (const categoryId of ['1', 'LAP', 1.5, 0, null]) {
      await http()
        .post('/api/assets')
        .send(newAsset({ serialNumber: 'SN-BADCAT', categoryId }))
        .expect(400);
    }
    const code = await http()
      .post('/api/assets')
      .send({ ...newAsset({ categoryId: undefined }), categoryCode: 'LAP' })
      .expect(400);
    expect(code.body.message).toContain(
      'property categoryCode should not exist',
    );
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

    await http().patch(url).send({ categoryId: 999, version: 1 }).expect(400);
    await http()
      .patch(url)
      .send({ serialNumber: null, version: 1 })
      .expect(400);
    await http().patch(url).send({ brand: '', version: 1 }).expect(400);
    await http().patch(url).send({ assetId: 5, version: 1 }).expect(400);
    await http()
      .patch(url)
      .send({ holderType: null, holderId: null, version: 1 })
      .expect(400);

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
