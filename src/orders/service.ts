/**
 * Order rules shared by every channel (portal, email intake, VMS hub): validation against the rate
 * card, holds when a customer's rate disagrees with ours, cut-off fees on late reductions and
 * cancellations, and compare-and-set updates with a bounded retry.
 */
import { Business } from '../config';
import { applyChange, Amendment, InvalidOrder, ShiftOrder, ShiftSpec, Source, validateSpec } from '../domain/order';
import { OrderStore, StaleOrder } from './store';

export interface NewOrder extends ShiftSpec {
  customerId: string;
  source: Source;
  externalRef?: string | null;
  externalVersion?: number;
  quotedRateCents?: number; // the rate the customer's system sent, if any
}

export class OrderService {
  constructor(
    private store: OrderStore,
    private b: Business,
    private clock: () => number = Date.now,
  ) {}

  async place(n: NewOrder): Promise<{ order: ShiftOrder; created: boolean }> {
    validateSpec(n, this.b);
    const rate = this.b.rateCards[n.role];
    const mismatch = n.quotedRateCents !== undefined && n.quotedRateCents !== rate;
    return this.store.insert({
      customerId: n.customerId,
      site: n.site,
      role: n.role,
      start: n.start,
      end: n.end,
      headcount: n.headcount,
      source: n.source,
      externalRef: n.externalRef ?? null,
      externalVersion: n.externalVersion ?? 0,
      rateCents: rate,
      // the customer's VMS shows a different rate: hold it before anyone is staffed against it
      status: mismatch ? 'ON_HOLD' : 'OPEN',
      holdReason: mismatch ? `rate mismatch: customer system ${n.quotedRateCents}, rate card ${rate}` : null,
      lateCancelFeeCents: 0,
      amendments: [],
      createdAt: this.clock(),
    });
  }

  async amend(id: string, change: Amendment['change'], origin: string, externalVersion?: number, at?: number): Promise<ShiftOrder> {
    for (let i = 0; i < 5; i++) {
      const o = await this.store.get(id);
      if (!o) throw new InvalidOrder(`unknown order ${id}`);
      const next = applyChange(o, change, at ?? this.clock(), externalVersion ?? o.amendments.length + 1, origin, this.b);
      if (externalVersion !== undefined) next.externalVersion = externalVersion;
      try {
        return await this.store.update(next);
      } catch (e) {
        if (!(e instanceof StaleOrder)) throw e;
      }
    }
    throw new StaleOrder(id);
  }

  async cancel(id: string, origin: string, externalVersion?: number, at?: number): Promise<ShiftOrder> {
    return this.amend(id, { cancelled: true }, origin, externalVersion, at);
  }

  /** A requisition cancelled before we ever saw it: recorded so that its late creation is stale. */
  async tombstone(customerId: string, source: Source, ref: string, version: number): Promise<ShiftOrder> {
    const { order } = await this.store.insert({
      customerId,
      source,
      externalRef: ref,
      externalVersion: version,
      site: '',
      role: '',
      start: 0,
      end: 0,
      headcount: 0,
      rateCents: 0,
      status: 'CANCELLED',
      holdReason: 'cancelled before the requisition arrived',
      lateCancelFeeCents: 0,
      amendments: [{ at: this.clock(), version, change: { cancelled: true }, feeCents: 0, origin: `${source}#${version}` }],
      createdAt: this.clock(),
    });
    return order;
  }

  async release(id: string, rateCents?: number): Promise<ShiftOrder> {
    const o = await this.store.get(id);
    if (!o) throw new InvalidOrder(`unknown order ${id}`);
    if (o.status !== 'ON_HOLD') return o;
    return this.store.update({ ...o, status: 'OPEN', holdReason: null, rateCents: rateCents ?? o.rateCents });
  }
}
