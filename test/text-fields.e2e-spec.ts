import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp } from './create-test-app.js';

// Text fields are trimmed, a blank one counts as empty, serial numbers and
// brands are stored in upper case, and serial numbers, category names and
// location descriptions are unique whatever their case.

describe('Trimmed text and names that ignore case (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());
  let locationId: number;

  /** A new asset at the location, with these fields. */
  const asset = (fields: Record<string, unknown>) => ({
    categoryId: 1,
    brand: 'Dell',
    holderType: 'location',
    holderId: locationId,
    ...fields,
  });

  beforeAll(async () => {
    app = await createTestApp();
    const location = await http()
      .post('/api/locations')
      .send({ description: 'Store Room' })
      .expect(201);
    locationId = location.body.locationId as number;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('categories', () => {
    it('trims the name, and refuses one that is only spaces', async () => {
      const res = await http()
        .post('/api/categories')
        .send({ name: '  Tablet  ' })
        .expect(201);
      expect(res.body.name).toBe('Tablet');
      await http()
        .get(`/api/categories/${res.body.categoryId}`)
        .expect(200)
        .expect((r) => expect(r.body.name).toBe('Tablet'));

      for (const name of ['   ', '\t\n']) {
        const blank = await http()
          .post('/api/categories')
          .send({ name })
          .expect(400);
        expect(blank.body.message).toEqual(['name should not be empty']);
      }
    });

    it('counts the length after trimming', async () => {
      const fifty = 'x'.repeat(50);
      await http()
        .post('/api/categories')
        .send({ name: `  ${fifty}  ` })
        .expect(201);
      await http()
        .post('/api/categories')
        .send({ name: `${fifty}y` })
        .expect(400);
    });

    it('refuses a name already in use in other capitals or with spaces', async () => {
      for (const name of ['laptop', 'LAPTOP', ' Laptop ']) {
        const res = await http()
          .post('/api/categories')
          .send({ name })
          .expect(409);
        expect(res.body.message).toBe(
          `Category name ${name.trim()} already exists`,
        );
      }
    });

    it("changes the case of a category's own name, but not to another's", async () => {
      const own = await http()
        .post('/api/categories')
        .send({ name: 'Headset' })
        .expect(201);
      const path = `/api/categories/${own.body.categoryId}`;

      const renamed = await http()
        .patch(path)
        .send({ name: 'HEADSET' })
        .expect(200);
      expect(renamed.body.name).toBe('HEADSET');

      await http().patch(path).send({ name: 'monitor' }).expect(409);
      await http().patch(path).send({ name: '  ' }).expect(400);
      await http()
        .patch(path)
        .send({ name: ' Headset ' })
        .expect(200)
        .expect((r) => expect(r.body.name).toBe('Headset'));
    });
  });

  describe('locations and employees', () => {
    it('trims a location, and refuses one in other capitals', async () => {
      const res = await http()
        .post('/api/locations')
        .send({ description: ' Lab 3 ' })
        .expect(201);
      expect(res.body.description).toBe('Lab 3');

      await http()
        .post('/api/locations')
        .send({ description: 'LAB 3' })
        .expect(409);
      await http()
        .post('/api/locations')
        .send({ description: '   ' })
        .expect(400);
      await http()
        .patch(`/api/locations/${res.body.locationId}`)
        .send({ description: 'lab 3' })
        .expect(200);
    });

    it('trims an employee, and still lets two share a name', async () => {
      const res = await http()
        .post('/api/employees')
        .send({ name: '  Ann Lee ' })
        .expect(201);
      expect(res.body.name).toBe('Ann Lee');

      await http().post('/api/employees').send({ name: 'ann lee' }).expect(201);
      await http().post('/api/employees').send({ name: '   ' }).expect(400);
      await http()
        .patch(`/api/employees/${res.body.employeeId}`)
        .send({ name: ' ' })
        .expect(400);
    });
  });

  describe('assets', () => {
    it('trims every text field, puts the serial number and brand in upper case, and saves a blank description as null', async () => {
      const res = await http()
        .post('/api/assets')
        .send(
          asset({
            serialNumber: ' sn-100 ',
            brand: ' Dell ',
            description: '   ',
          }),
        )
        .expect(201);
      expect(res.body).toMatchObject({
        serialNumber: 'SN-100',
        brand: 'DELL',
        description: null,
      });
    });

    it('refuses a serial number or brand that is only spaces', async () => {
      const serial = await http()
        .post('/api/assets')
        .send(asset({ serialNumber: '   ' }))
        .expect(400);
      expect(serial.body.message).toEqual(['serialNumber should not be empty']);

      const brand = await http()
        .post('/api/assets')
        .send(asset({ serialNumber: 'SN-101', brand: '  ' }))
        .expect(400);
      expect(brand.body.message).toEqual(['brand should not be empty']);
    });

    it('refuses a serial number already in use in other capitals', async () => {
      await http()
        .post('/api/assets')
        .send(asset({ serialNumber: 'SN-200' }))
        .expect(201);
      const res = await http()
        .post('/api/assets')
        .send(asset({ serialNumber: ' sn-200' }))
        .expect(409);
      expect(res.body.message).toBe('Serial number SN-200 already exists');
    });

    it("takes an asset's own serial number in other capitals as no change, but not another's", async () => {
      await http()
        .post('/api/assets')
        .send(asset({ serialNumber: 'SN-300' }))
        .expect(201);
      const own = await http()
        .post('/api/assets')
        .send(asset({ serialNumber: 'sn-301', brand: 'dell' }))
        .expect(201);
      expect(own.body).toMatchObject({ serialNumber: 'SN-301', brand: 'DELL' });
      const path = `/api/assets/${own.body.assetId}`;

      // Saved as SN-301, which it already is: not a duplicate of itself.
      const same = await http()
        .patch(path)
        .send({ serialNumber: ' sn-301 ', version: 1 })
        .expect(200);
      expect(same.body.serialNumber).toBe('SN-301');
      const version = same.body.version as number;

      const taken = await http()
        .patch(path)
        .send({ serialNumber: 'sn-300', version })
        .expect(409);
      expect(taken.body.message).toBe('Serial number SN-300 already exists');
      await http().patch(path).send({ brand: ' ', version }).expect(400);

      const trimmed = await http()
        .patch(path)
        .send({ brand: ' hp ', description: ' New ', version })
        .expect(200);
      expect(trimmed.body).toMatchObject({ brand: 'HP', description: 'New' });

      const cleared = await http()
        .patch(path)
        .send({ description: '  ', version: version + 1 })
        .expect(200);
      expect(cleared.body.description).toBeNull();
    });
  });

  // What the DTOs do, the database enforces too, for anything that does not
  // come through them (the seed, or a later bug).
  describe('the database', () => {
    const insert = (sql: string, ...values: unknown[]) =>
      app.get(DataSource).query(sql, values);
    const insertAsset = (
      serialNumber: string,
      brand: string,
      description: string | null = null,
    ) =>
      insert(
        'INSERT INTO "assets" ("serialNumber", "categoryId", "brand", "holderType", "holderId", "description") VALUES (?, 1, ?, ?, ?, ?)',
        serialNumber,
        brand,
        'location',
        locationId,
        description,
      );

    it('refuses blank and untrimmed text', async () => {
      for (const name of ['', '   ', 'Tablet ', '\tTablet']) {
        await expect(
          insert('INSERT INTO "categories" ("name") VALUES (?)', name),
        ).rejects.toThrow(/CHECK constraint failed/);
      }
      await expect(
        insert('INSERT INTO "employees" ("name") VALUES (?)', ' '),
      ).rejects.toThrow(/CHECK constraint failed/);
      await expect(
        insert('INSERT INTO "locations" ("description") VALUES (?)', 'Lab '),
      ).rejects.toThrow(/CHECK constraint failed/);
      await expect(insertAsset('SN-900', 'DELL', '')).rejects.toThrow(
        /CHECK constraint failed: CHK_assets_description/,
      );
    });

    it('refuses a serial number or brand that is not in upper case', async () => {
      await expect(insertAsset('sn-901', 'DELL')).rejects.toThrow(
        /CHECK constraint failed: CHK_assets_serialNumber_upper_case/,
      );
      await expect(insertAsset('SN-902', 'Dell')).rejects.toThrow(
        /CHECK constraint failed: CHK_assets_brand_upper_case/,
      );
      await insertAsset('SN-903', 'DELL'); // the same, in upper case: accepted
    });

    it('refuses a name in other capitals, as the unique index ignores case', async () => {
      await expect(
        insert('INSERT INTO "categories" ("name") VALUES (?)', 'PRINTER'),
      ).rejects.toThrow(/UNIQUE constraint failed/);
      await expect(
        insert(
          'INSERT INTO "locations" ("description") VALUES (?)',
          'store room',
        ),
      ).rejects.toThrow(/UNIQUE constraint failed/);
    });
  });
});
