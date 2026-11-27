import { berlinDay } from '../../shared/time/berlin';
import { ShiftOrder, Source, Status } from './types';

export type Filter = 'all' | 'attention' | 'open' | 'cancelled';

export interface Column {
  day: string;
  first: number;
  orders: ShiftOrder[];
  workers: number;
}

export function matches(o: ShiftOrder, f: Filter, source: Source | 'all'): boolean {
  if (source !== 'all' && o.source !== source) return false;
  if (f === 'attention') return o.status === 'ON_HOLD';
  if (f === 'open') return o.status === 'OPEN';
  if (f === 'cancelled') return o.status === 'CANCELLED';
  return true;
}

/** Orders as day columns in Berlin time, shifts in start order, live headcount per day. */
export function columns(orders: ShiftOrder[], f: Filter, source: Source | 'all', maxDays = 5): Column[] {
  const byDay = new Map<string, Column>();
  for (const o of [...orders].sort((a, b) => a.start - b.start)) {
    if (!matches(o, f, source)) continue;
    const day = berlinDay(o.start);
    const col = byDay.get(day) ?? { day, first: o.start, orders: [], workers: 0 };
    col.orders.push(o);
    if (o.status === 'OPEN' || o.status === 'ON_HOLD') col.workers += o.headcount;
    byDay.set(day, col);
  }
  return [...byDay.values()].slice(0, maxDays);
}

export interface Summary {
  open: number;
  workers: number;
  held: number;
  feesCents: number;
}

export function summarize(orders: ShiftOrder[]): Summary {
  const count = (s: Status) => orders.filter((o) => o.status === s);
  return {
    open: count('OPEN').length,
    workers: [...count('OPEN'), ...count('ON_HOLD')].reduce((n, o) => n + o.headcount, 0),
    held: count('ON_HOLD').length,
    feesCents: orders.reduce((n, o) => n + o.lateCancelFeeCents, 0),
  };
}

export const euro = (cents: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(cents / 100);
