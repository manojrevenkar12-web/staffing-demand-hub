/**
 * Order persistence. Two invariants live here rather than in the callers:
 *  - one order per (source, external reference): a second create for the same requisition returns
 *    the existing order (PostgreSQL: unique index; memory: a map);
 *  - updates are compare-and-set on `version`, so two writers cannot both apply a change.
 */
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { ShiftOrder } from '../domain/order';

export class StaleOrder extends Error {}

export interface OrderStore {
  insert(o: Omit<ShiftOrder, 'id' | 'version'>): Promise<{ order: ShiftOrder; created: boolean }>;
  get(id: string): Promise<ShiftOrder | null>;
  byExternal(source: string, ref: string): Promise<ShiftOrder | null>;
  update(o: ShiftOrder): Promise<ShiftOrder>;
  list(filter?: { customerId?: string; status?: string }): Promise<ShiftOrder[]>;
}

export class MemoryOrderStore implements OrderStore {
  private orders = new Map<string, ShiftOrder>();
  private ext = new Map<string, string>();

  async insert(o: Omit<ShiftOrder, 'id' | 'version'>) {
    const key = o.externalRef ? `${o.source}|${o.externalRef}` : null;
    if (key && this.ext.has(key)) return { order: structuredClone(this.orders.get(this.ext.get(key)!)!), created: false };
    const order: ShiftOrder = { ...structuredClone(o), id: randomUUID(), version: 0 };
    this.orders.set(order.id, order);
    if (key) this.ext.set(key, order.id);
    return { order: structuredClone(order), created: true };
  }

  async get(id: string) {
    const o = this.orders.get(id);
    return o ? structuredClone(o) : null;
  }

  async byExternal(source: string, ref: string) {
    const id = this.ext.get(`${source}|${ref}`);
    return id ? this.get(id) : null;
  }

  async update(o: ShiftOrder) {
    const cur = this.orders.get(o.id);
    if (!cur || cur.version !== o.version) throw new StaleOrder(o.id);
    const next = { ...structuredClone(o), version: o.version + 1 };
    this.orders.set(o.id, next);
    return structuredClone(next);
  }

  async list(filter: { customerId?: string; status?: string } = {}) {
    return [...this.orders.values()]
      .filter((o) => (!filter.customerId || o.customerId === filter.customerId) && (!filter.status || o.status === filter.status))
      .sort((a, b) => a.start - b.start)
      .map((o) => structuredClone(o));
  }
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS shift_orders (
  id uuid PRIMARY KEY,
  customer_id text NOT NULL,
  source text NOT NULL,
  external_ref text,
  version integer NOT NULL DEFAULT 0,
  status text NOT NULL,
  start_at timestamptz NOT NULL,
  doc jsonb NOT NULL,
  CONSTRAINT one_order_per_requisition UNIQUE (source, external_ref)
);
CREATE INDEX IF NOT EXISTS shift_orders_customer_start ON shift_orders (customer_id, start_at);
CREATE INDEX IF NOT EXISTS shift_orders_status ON shift_orders (status);
`;

export class PgOrderStore implements OrderStore {
  constructor(private pool: Pool) {}

  async init() {
    await this.pool.query(SCHEMA);
  }

  private row(r: { id: string; version: number; doc: Omit<ShiftOrder, 'id' | 'version'> } | undefined): ShiftOrder | null {
    return r ? { ...r.doc, id: r.id, version: r.version } : null;
  }

  async insert(o: Omit<ShiftOrder, 'id' | 'version'>) {
    const id = randomUUID();
    const r = await this.pool.query(
      `INSERT INTO shift_orders (id, customer_id, source, external_ref, status, start_at, doc)
       VALUES ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0), $7) ON CONFLICT (source, external_ref) DO NOTHING RETURNING id, version, doc`,
      [id, o.customerId, o.source, o.externalRef, o.status, o.start, JSON.stringify(o)],
    );
    if (r.rowCount === 1) return { order: this.row(r.rows[0])!, created: true };
    return { order: (await this.byExternal(o.source, o.externalRef!))!, created: false };
  }

  async get(id: string) {
    const r = await this.pool.query('SELECT id, version, doc FROM shift_orders WHERE id = $1', [id]);
    return this.row(r.rows[0]);
  }

  async byExternal(source: string, ref: string) {
    const r = await this.pool.query('SELECT id, version, doc FROM shift_orders WHERE source = $1 AND external_ref = $2', [source, ref]);
    return this.row(r.rows[0]);
  }

  async update(o: ShiftOrder) {
    const { id, version, ...doc } = o;
    const r = await this.pool.query(
      `UPDATE shift_orders SET doc = $3, status = $4, start_at = to_timestamp($5 / 1000.0), version = version + 1
       WHERE id = $1 AND version = $2 RETURNING id, version, doc`,
      [id, version, JSON.stringify(doc), o.status, o.start],
    );
    if (r.rowCount !== 1) throw new StaleOrder(id);
    return this.row(r.rows[0])!;
  }

  async list(filter: { customerId?: string; status?: string } = {}) {
    const r = await this.pool.query(
      `SELECT id, version, doc FROM shift_orders WHERE ($1::text IS NULL OR customer_id = $1) AND ($2::text IS NULL OR status = $2)
       ORDER BY start_at, id`,
      [filter.customerId ?? null, filter.status ?? null],
    );
    return r.rows.map((x) => this.row(x)!);
  }
}
