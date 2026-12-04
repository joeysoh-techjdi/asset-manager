import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp } from './create-test-app.js';

describe('Employees (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('starts with no employees', async () => {
    await http().get('/api/employees').expect(200, []);
  });

  it('runs the full create, read, rename, delete cycle', async () => {
    const created = await http()
      .post('/api/employees')
      .send({ name: 'Aisha Rahman' })
      .expect(201);
    expect(created.body).toEqual({ employeeId: 1, name: 'Aisha Rahman' });
    const url = '/api/employees/1';

    await http().get(url).expect(200, { employeeId: 1, name: 'Aisha Rahman' });
    await http()
      .patch(url)
      .send({ name: 'Aisha Rahman-Lee' })
      .expect(200, { employeeId: 1, name: 'Aisha Rahman-Lee' });

    await http().delete(url).expect(204);
    await http().get(url).expect(404);
    await http().patch(url).send({ name: 'Back' }).expect(404);
    await http().delete(url).expect(404);
    await http().get('/api/employees').expect(200, []);

    // Soft delete: the row is kept, marked deleted.
    const rows: { deletedAt: string | null }[] = await app
      .get(DataSource)
      .query('SELECT deletedAt FROM employees WHERE employeeId = 1');
    expect(rows[0].deletedAt).not.toBeNull();
  });

  it('allows two employees with the same name, listed by name then ID', async () => {
    const ids: number[] = [];
    for (const name of ['Marcus Lee', 'Daniel Tan', 'Daniel Tan']) {
      const res = await http()
        .post('/api/employees')
        .send({ name })
        .expect(201);
      ids.push(res.body.employeeId as number);
    }
    const list = await http().get('/api/employees').expect(200);
    expect(list.body).toEqual([
      { employeeId: ids[1], name: 'Daniel Tan' },
      { employeeId: ids[2], name: 'Daniel Tan' },
      { employeeId: ids[0], name: 'Marcus Lee' },
    ]);
  });

  it('rejects invalid input with 400', async () => {
    await http().post('/api/employees').send({}).expect(400);
    await http().post('/api/employees').send({ name: '' }).expect(400);
    await http()
      .post('/api/employees')
      .send({ name: 'x'.repeat(101) })
      .expect(400);
    const id = await http()
      .post('/api/employees')
      .send({ employeeId: 7, name: 'X' })
      .expect(400);
    expect(id.body.message).toContain('property employeeId should not exist');
    await http().patch('/api/employees/2').send({ name: null }).expect(400);
    await http().get('/api/employees/abc').expect(400);
  });

  describe('deleting an employee who has assets on loan', () => {
    const lend = async (serialNumber: string, employeeId: number) => {
      const res = await http()
        .post('/api/assets')
        .send({
          serialNumber,
          categoryId: 1,
          brand: 'Dell',
          holderType: 'employee',
          holderId: employeeId,
        })
        .expect(201);
      return res.body as { assetId: number; version: number };
    };
    const newEmployee = async (name: string) =>
      (await http().post('/api/employees').send({ name }).expect(201)).body
        .employeeId as number;

    it('is refused until the assets are back at a location or deleted', async () => {
      const employeeId = await newEmployee('Priya Nair');
      const url = `/api/employees/${employeeId}`;
      const laptop = await lend('SN-PRIYA-1', employeeId);
      const phone = await lend('SN-PRIYA-2', employeeId);

      const two = await http().delete(url).expect(409);
      expect(two.body.message).toBe(
        'Employee Priya Nair has 2 assets on loan. Move them to a location or another employee, or delete them, first.',
      );

      // The laptop goes back to a location; the phone is deleted.
      const store = await http()
        .post('/api/locations')
        .send({ description: 'IT Store Room' })
        .expect(201);
      await http()
        .patch(`/api/assets/${laptop.assetId}`)
        .send({
          holderType: 'location',
          holderId: store.body.locationId,
          version: laptop.version,
        })
        .expect(200);
      const one = await http().delete(url).expect(409);
      expect(one.body.message).toContain('has 1 asset on loan. Move it');

      await http()
        .delete(`/api/assets/${phone.assetId}?version=${phone.version}`)
        .expect(204);
      await http().delete(url).expect(204);
      await http().get(url).expect(404);
    });

    it('counts only the assets lent to that employee', async () => {
      // Two employees with one name: only the one who has the asset stays.
      const holder = await newEmployee('Ethan Lim');
      const other = await newEmployee('Ethan Lim');
      await lend('SN-ETHAN-1', holder);

      await http().delete(`/api/employees/${holder}`).expect(409);
      await http().delete(`/api/employees/${other}`).expect(204);
    });
  });
});
