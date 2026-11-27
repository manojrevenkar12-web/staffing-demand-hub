/**
 * The integration hub: every channel's events become orders through one path.
 *  - one order per requisition (store unique key), so duplicates and re-sent files cannot double it;
 *  - a revision is applied only if it is newer than the one the order holds; older ones are stale;
 *  - a cancellation that arrives before its requisition still wins: the order is created cancelled;
 *  - a rate that disagrees with our rate card holds the order for an account manager;
 *  - anything unparseable goes to a rejection queue with the raw line, never silently dropped.
 */
import { ShiftOrder } from '../domain/order';
import { OrderService } from '../orders/service';
import { OrderStore } from '../orders/store';
import { ExternalEvent, Rejected } from './events';

export type HubResult = 'created' | 'amended' | 'cancelled' | 'stale' | 'held' | 'rejected' | 'unchanged';

export class IntegrationHub {
  public rejected: Rejected[] = [];
  public counts: Record<HubResult, number> = emptyCounts();
  /** The same counts per channel, plus when each channel last delivered anything. */
  public bySource: Record<string, { counts: Record<HubResult, number>; lastAt: number | null }> = {};

  constructor(
    private store: OrderStore,
    private orders: OrderService,
  ) {}

  async receive(items: Array<ExternalEvent | Rejected>): Promise<HubResult[]> {
    const out: HubResult[] = [];
    for (const it of items) out.push(await this.apply(it));
    return out;
  }

  async apply(it: ExternalEvent | Rejected, now = Date.now()): Promise<HubResult> {
    const r = await this.route(it);
    const s = (this.bySource[it.source] ??= { counts: emptyCounts(), lastAt: null });
    s.counts[r]++;
    s.lastAt = now;
    return r;
  }

  private async route(it: ExternalEvent | Rejected): Promise<HubResult> {
    if ('reason' in it) {
      this.rejected.push(it);
      return this.count('rejected');
    }
    const e = it;
    const existing = await this.store.byExternal(e.source, e.ref);
    if (!existing) {
      if (e.kind === 'cancel') {
        // the cancellation overtook the requisition: keep a tombstone so the late create is stale
        await this.orders.tombstone(e.customerId, e.source, e.ref, e.version);
        return this.count('cancelled');
      }
      try {
        const { order, created } = await this.orders.place({
          ...e.spec!,
          customerId: e.customerId,
          source: e.source,
          externalRef: e.ref,
          externalVersion: e.version,
          quotedRateCents: e.quotedRateCents,
        });
        if (!created) return this.route(e); // lost a race with the same requisition: apply as an update
        return this.count(order.status === 'ON_HOLD' ? 'held' : 'created');
      } catch (err) {
        this.rejected.push({
          source: e.source,
          customerId: e.customerId,
          ref: e.ref,
          reason: (err as Error).message,
          raw: JSON.stringify(e.spec),
        });
        return this.count('rejected');
      }
    }
    if (e.version <= existing.externalVersion) return this.count('stale');
    if (e.kind === 'cancel') {
      await this.orders.cancel(existing.id, `${e.source}#${e.version}`, e.version, e.changedAt);
      return this.count('cancelled');
    }
    const change = diff(existing, e);
    if (!change) {
      await this.orders.amend(existing.id, {}, `${e.source}#${e.version}`, e.version);
      return this.count('unchanged');
    }
    try {
      await this.orders.amend(existing.id, change, `${e.source}#${e.version}`, e.version, e.changedAt);
    } catch (err) {
      this.rejected.push({
        source: e.source,
        customerId: e.customerId,
        ref: e.ref,
        reason: (err as Error).message,
        raw: JSON.stringify(e.spec),
      });
      return this.count('rejected');
    }
    return this.count('amended');
  }

  private count(r: HubResult): HubResult {
    this.counts[r]++;
    return r;
  }
}

function emptyCounts(): Record<HubResult, number> {
  return { created: 0, amended: 0, cancelled: 0, stale: 0, held: 0, rejected: 0, unchanged: 0 };
}

function diff(o: ShiftOrder, e: ExternalEvent): Partial<ShiftOrder> | null {
  const s = e.spec!;
  const c: Partial<ShiftOrder> = {};
  if (s.headcount !== o.headcount) c.headcount = s.headcount;
  if (s.start !== o.start) c.start = s.start;
  if (s.end !== o.end) c.end = s.end;
  if (s.site !== o.site) c.site = s.site;
  if (s.role !== o.role) c.role = s.role;
  return Object.keys(c).length ? c : null;
}
