import { describe, expect, it } from 'vitest';
import { columns, summarize } from './board';
import { ShiftOrder } from './types';

const H = 3_600_000;
const base = Date.UTC(2026, 11, 7, 5); // 06:00 Berlin, 7 Dec
const o = (id: string, startOffsetH: number, over: Partial<ShiftOrder> = {}): ShiftOrder => ({
  id,
  customerId: 'c',
  site: 'Halle 3',
  role: 'picker',
  start: base + startOffsetH * H,
  end: base + (startOffsetH + 8) * H,
  headcount: 4,
  source: 'portal',
  externalRef: null,
  externalVersion: 0,
  rateCents: 2450,
  status: 'OPEN',
  holdReason: null,
  lateCancelFeeCents: 0,
  amendments: [],
  ...over,
});

describe('shift board', () => {
  it('groups by Berlin day, not UTC day', () => {
    // 23:30 UTC on 7 Dec is 00:30 on 8 Dec in Berlin
    const cols = columns([o('a', 0), o('b', 18.5)], 'all', 'all');
    expect(cols.map((c) => [c.day, c.orders.map((x) => x.id)])).toEqual([
      ['2026-12-07', ['a']],
      ['2026-12-08', ['b']],
    ]);
  });
  it('filters by status and channel and counts only live workers', () => {
    const list = [
      o('a', 0),
      o('b', 1, { status: 'ON_HOLD', source: 'vms:beeline' }),
      o('c', 2, { status: 'CANCELLED', lateCancelFeeCents: 9800 }),
    ];
    expect(columns(list, 'attention', 'all')[0].orders.map((x) => x.id)).toEqual(['b']);
    expect(columns(list, 'all', 'vms:beeline')[0].orders.map((x) => x.id)).toEqual(['b']);
    expect(columns(list, 'all', 'all')[0].workers).toBe(8);
    expect(summarize(list)).toEqual({ open: 1, workers: 8, held: 1, feesCents: 9800 });
  });
});
