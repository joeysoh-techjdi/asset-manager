import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp } from './create-test-app.js';

interface Category {
  categoryId: number;
  name: string;
}

describe('Categories (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  /** Reads the row straight from the database, deleted or not. */
  const rawCategory = async (categoryId: number) => {
    const rows: { name: string; deletedAt: string | null }[] = await app
      .get(DataSource)
      .query('SELECT name, deletedAt FROM categories WHERE categoryId = ?', [
        categoryId,
      ]);
    return rows[0];
  };

  const createCategory = async (name: string): Promise<Category> => {
    const res = await http().post('/api/categories').send({ name }).expect(201);
    return res.body as Category;
  };

  /** Where the test assets are: made in beforeAll. */
  let locationId: number;

  const createAsset = async (serialNumber: string, categoryId: number) => {
    const res = await http()
      .post('/api/assets')
      .send({
        serialNumber,
        categoryId,
        brand: 'Dell',
        holderType: 'location',
        holderId: locationId,
      })
      .expect(201);
    return res.body as { assetId: number; version: number };
  };

  beforeAll(async () => {
    app = await createTestApp();
    const res = await http()
      .post('/api/locations')
      .send({ description: 'HQ' })
      .expect(201);
    locationId = res.body.locationId as number;
  });

  afterAll(async () => {
    await app.close();
  });

  it('starts with the default categories, IDs 1 to 5, sorted by name', async () => {
    const res = await http().get('/api/categories').expect(200);
    expect(res.body).toEqual([
      { categoryId: 2, name: 'Desktop' },
      { categoryId: 1, name: 'Laptop' },
      { categoryId: 3, name: 'Monitor' },
      { categoryId: 4, name: 'Phone' },
      { categoryId: 5, name: 'Printer' },
    ]);
  });

  it('runs the full create, read, rename, delete cycle', async () => {
    const created = await createCategory('Tablet');
    expect(created).toEqual({
      categoryId: expect.any(Number),
      name: 'Tablet',
    });
    const { categoryId } = created;
    expect(categoryId).toBeGreaterThan(5);
    const url = `/api/categories/${categoryId}`;

    await http().get(url).expect(200, { categoryId, name: 'Tablet' });
    const list = await http().get('/api/categories').expect(200);
    expect(list.body).toContainEqual({ categoryId, name: 'Tablet' });

    await http()
      .patch(url)
      .send({ name: 'Tablets' })
      .expect(200, { categoryId, name: 'Tablets' });

    await http().delete(url).expect(204);
    await http().get(url).expect(404);
    await http().patch(url).send({ name: 'Back' }).expect(404);
    await http().delete(url).expect(404);
    const after = await http().get('/api/categories').expect(200);
    expect((after.body as Category[]).map((c) => c.categoryId)).not.toContain(
      categoryId,
    );

    // Soft delete: the row is kept, marked deleted, and never sent out.
    const row = await rawCategory(categoryId);
    expect(row.name).toBe('Tablets');
    expect(row.deletedAt).not.toBeNull();
    expect(created).not.toHaveProperty('deletedAt');
  });

  it('lets the name of a deleted category be used again, by a new category', async () => {
    const first = await createCategory('Scanner');
    await http().delete(`/api/categories/${first.categoryId}`).expect(204);

    const second = await createCategory('Scanner');
    expect(second.categoryId).not.toBe(first.categoryId);

    // ...but only once: the new category holds it now.
    await http().post('/api/categories').send({ name: 'Scanner' }).expect(409);
    await http().delete(`/api/categories/${second.categoryId}`).expect(204);
  });

  it('rejects the ID, a code or any other unknown field with 400', async () => {
    const res = await http()
      .post('/api/categories')
      .send({ categoryId: 99, code: 'TST', name: 'Test' })
      .expect(400);
    expect(res.body.message).toContain('property categoryId should not exist');
    expect(res.body.message).toContain('property code should not exist');

    await http()
      .patch('/api/categories/1')
      .send({ categoryId: 9, name: 'Notebook' })
      .expect(400);
    await http().get('/api/categories/1').expect(200, {
      categoryId: 1,
      name: 'Laptop',
    });
  });

  it('rejects a missing, empty, too long or null name with 400', async () => {
    await http().post('/api/categories').send({}).expect(400);
    await http().post('/api/categories').send({ name: '' }).expect(400);
    await http()
      .post('/api/categories')
      .send({ name: 'x'.repeat(51) })
      .expect(400);
    await http().patch('/api/categories/1').send({ name: null }).expect(400);
  });

  it('rejects a duplicate name with 409', async () => {
    const dup = await http()
      .post('/api/categories')
      .send({ name: 'Laptop' })
      .expect(409);
    expect(dup.body.message).toBe('Category name Laptop already exists');

    await http()
      .patch('/api/categories/1')
      .send({ name: 'Desktop' })
      .expect(409);
  });

  it('rejects a non-numeric ID with 400 and an unknown ID with 404', async () => {
    await http().get('/api/categories/LAP').expect(400);
    await http().delete('/api/categories/LAP').expect(400);
    await http().get('/api/categories/999').expect(404);
    await http().patch('/api/categories/999').send({ name: 'X' }).expect(404);
    const res = await http().delete('/api/categories/999').expect(404);
    expect(res.body.message).toBe('Category 999 not found');
  });

  describe('deleting a category in use', () => {
    it('is refused while an asset that is not deleted uses it', async () => {
      const { categoryId } = await createCategory('Docking station');
      const first = await createAsset('SN-DOCK-1', categoryId);

      const one = await http()
        .delete(`/api/categories/${categoryId}`)
        .expect(409);
      expect(one.body.message).toBe(
        'Category Docking station is used by 1 asset. Move it to another category or delete it first.',
      );
      const second = await createAsset('SN-DOCK-2', categoryId);
      const two = await http()
        .delete(`/api/categories/${categoryId}`)
        .expect(409);
      expect(two.body.message).toContain('is used by 2 assets.');
      expect((await rawCategory(categoryId)).deletedAt).toBeNull();

      // Once the assets are deleted, the category can be.
      for (const asset of [first, second]) {
        await http()
          .delete(`/api/assets/${asset.assetId}?version=${asset.version}`)
          .expect(204);
      }
      await http().delete(`/api/categories/${categoryId}`).expect(204);

      // The deleted assets still point to it.
      const rows: { categoryId: number }[] = await app
        .get(DataSource)
        .query('SELECT categoryId FROM assets WHERE serialNumber LIKE ?', [
          'SN-DOCK-%',
        ]);
      expect(rows).toEqual([{ categoryId }, { categoryId }]);
    });

    it('is allowed once its assets have moved to another category', async () => {
      const { categoryId } = await createCategory('Headset');
      const asset = await createAsset('SN-HEAD-1', categoryId);
      await http().delete(`/api/categories/${categoryId}`).expect(409);

      await http()
        .patch(`/api/assets/${asset.assetId}`)
        .send({ categoryId: 1, version: asset.version })
        .expect(200);
      await http().delete(`/api/categories/${categoryId}`).expect(204);

      await http()
        .delete(`/api/assets/${asset.assetId}?version=${asset.version + 1}`)
        .expect(204);
    });

    it('a deleted category cannot be given to an asset', async () => {
      const { categoryId } = await createCategory('Keyboard');
      await http().delete(`/api/categories/${categoryId}`).expect(204);

      const res = await http()
        .post('/api/assets')
        .send({
          serialNumber: 'SN-KBD-1',
          categoryId,
          brand: 'Logitech',
          holderType: 'location',
          holderId: locationId,
        })
        .expect(400);
      expect(res.body.message).toBe('Category Keyboard has been deleted');
    });
  });
});
