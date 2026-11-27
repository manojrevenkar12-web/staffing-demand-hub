import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HOUR } from '../../src/domain/order';
import { fromBeeline } from '../../src/hub/adapters/beeline';
import { PgOrderStore, StaleOrder } from '../../src/orders/store';
import { req, roles, setup, START } from '../helpers/fixtures';

const url = process.env.DATABASE_URL;
const pool = url ? new Pool({ connectionString: url }) : null;
const store = pool ? new PgOrderStore(pool) : null;

describe.skipIf(!url)('PostgreSQL order store', () => {
  beforeAll(async () => {
    await pool!.query('DROP TABLE IF EXISTS shift_orders');
    await store!.init();
  });
  afterAll(async () => pool?.end());

  it('the unique key makes concurrent creates of one requisition a single order', async () => {
    const hubs = Array.from({ length: 8 }, () => setup(store!).hub);
    await Promise.all(hubs.map((h) => h.receive([fromBeeline('acme', req(1, { requisitionId: 'RACE-1' }), roles, 0)])));
    const rows = await pool!.query("SELECT count(*)::int AS n FROM shift_orders WHERE external_ref = 'RACE-1'");
    expect(rows.rows[0].n).toBe(1);
  });

  it('compare-and-set refuses a write based on an old version', async () => {
    const { orders } = setup(store!);
    const { order } = await orders.place({
      customerId: 'c',
      source: 'portal',
      site: 'Halle 3',
      role: 'picker',
      start: START,
      end: START + 8 * HOUR,
      headcount: 5,
    });
    await store!.update({ ...order, headcount: 6 });
    await expect(store!.update({ ...order, headcount: 7 })).rejects.toBeInstanceOf(StaleOrder);
    expect((await store!.get(order.id))!.headcount).toBe(6);
  });

  it('concurrent amendments all land through the retry', async () => {
    const { orders } = setup(store!);
    const { order } = await orders.place({
      customerId: 'c',
      source: 'portal',
      site: 'Halle 3',
      role: 'picker',
      start: START,
      end: START + 8 * HOUR,
      headcount: 5,
    });
    await Promise.all([1, 2, 3].map((i) => orders.amend(order.id, { headcount: 5 + i }, `w${i}`)));
    const o = (await store!.get(order.id))!;
    expect(o.amendments).toHaveLength(3);
    expect(o.version).toBe(3);
  });
});
