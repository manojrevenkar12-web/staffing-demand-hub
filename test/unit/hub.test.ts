import { describe, expect, it } from 'vitest';
import { HOUR } from '../../src/domain/order';
import { fromBeeline } from '../../src/hub/adapters/beeline';
import { reconcile } from '../../src/timesheets/reconcile';
import { b, req, roles, setup, START } from '../helpers/fixtures';

const ev = (...a: Parameters<typeof req>) => fromBeeline('acme', req(...a), roles, 0);

describe('integration hub', () => {
  it('creates once, ignores duplicates and older revisions', async () => {
    const { hub, store } = setup();
    expect(await hub.receive([ev(1), ev(1), ev(3, { positions: 12 }), ev(2, { positions: 8 })])).toEqual([
      'created',
      'stale',
      'amended',
      'stale',
    ]);
    const all = await store.list();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ headcount: 12, externalVersion: 3 });
  });

  it('keeps a cancellation that overtook its requisition', async () => {
    const { hub, store } = setup();
    expect(await hub.receive([ev(2, { status: 'CANCELLED' }), ev(1)])).toEqual(['cancelled', 'stale']);
    expect((await store.list())[0].status).toBe('CANCELLED');
  });

  it('holds an order whose customer rate disagrees with the rate card', async () => {
    const { hub, store, orders } = setup();
    expect(await hub.receive([ev(1, { billRate: 22.0 })])).toEqual(['held']);
    const [o] = await store.list();
    expect(o.status).toBe('ON_HOLD');
    expect(o.holdReason).toMatch(/rate mismatch/);
    expect((await orders.release(o.id)).status).toBe('OPEN');
  });

  it('bills the cut-off fee at the time the customer changed it, not when we heard', async () => {
    const { hub, store } = setup();
    await hub.receive([ev(1)]);
    // changed 30 h before start (outside the cut-off) but delivered late
    await hub.receive([ev(2, { positions: 6, updatedAt: new Date(START - 30 * HOUR).toISOString() })]);
    expect((await store.list())[0].lateCancelFeeCents).toBe(0);
    await hub.receive([ev(3, { status: 'CANCELLED', updatedAt: new Date(START - 5 * HOUR).toISOString() })]);
    expect((await store.list())[0].lateCancelFeeCents).toBe(6 * b.lateCancelBillableHours * b.rateCards.picker);
  });

  it('queues unparseable events with the raw payload', async () => {
    const { hub } = setup();
    await hub.receive([ev(1, { jobTitle: 'Pilot' })]);
    expect(hub.rejected[0]).toMatchObject({ ref: 'REQ-1', reason: expect.stringContaining('Pilot') });
  });
});

describe('timesheet reconciliation', () => {
  it('invoices only lines within tolerance and holds the rest with a reason', async () => {
    const { orders } = setup();
    const { order } = await orders.place({
      customerId: 'c',
      source: 'portal',
      site: 'Halle 3',
      role: 'picker',
      start: START,
      end: START + 8 * HOUR,
      headcount: 3,
    });
    const r = reconcile(
      order,
      [
        { workerId: 'w1', ourMinutes: 480, customerApprovedMinutes: 470 },
        { workerId: 'w2', ourMinutes: 480, customerApprovedMinutes: 420 },
        { workerId: 'w3', ourMinutes: 480, customerApprovedMinutes: null },
      ],
      b,
    );
    expect(r.ready).toEqual([{ workerId: 'w1', minutes: 470, amountCents: Math.round((470 / 60) * b.rateCards.picker) }]);
    expect(r.held.map((h) => h.workerId)).toEqual(['w2', 'w3']);
    expect(reconcile(order, [{ workerId: 'w1', ourMinutes: 480, customerApprovedMinutes: 480 }], b, 2000).held[0].reason).toMatch(/rate/);
  });
});
