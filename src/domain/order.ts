/**
 * A staffing order: N workers of a role at a site for one shift. Orders change after they are
 * placed (headcount, times) and get cancelled; every change is an amendment with a version, so
 * the order's history is the audit trail the customer's invoice is checked against.
 */
import { Business } from '../config';

export const HOUR = 3_600_000;

export type Source = 'portal' | 'email' | 'vms:beeline' | 'vms:fieldglass' | 'sftp:csv';

export type OrderStatus = 'OPEN' | 'ON_HOLD' | 'CANCELLED' | 'COMPLETED';

export interface ShiftSpec {
  site: string;
  role: string;
  start: number; // epoch ms
  end: number;
  headcount: number;
}

export interface Amendment {
  at: number;
  version: number;
  change: Partial<ShiftSpec> & { cancelled?: boolean };
  feeCents: number;
  origin: string;
}

export interface ShiftOrder extends ShiftSpec {
  id: string;
  customerId: string;
  source: Source;
  externalRef: string | null;
  externalVersion: number;
  rateCents: number;
  status: OrderStatus;
  holdReason: string | null;
  version: number; // our own optimistic-lock version
  lateCancelFeeCents: number;
  amendments: Amendment[];
  createdAt: number;
}

export class InvalidOrder extends Error {}

export function validateSpec(s: ShiftSpec, b: Business): void {
  if (!b.rateCards[s.role]) throw new InvalidOrder(`unknown role ${s.role}`);
  if (!(s.headcount >= 1 && s.headcount <= 200 && Number.isInteger(s.headcount))) throw new InvalidOrder('headcount must be 1..200');
  if (!(s.end > s.start)) throw new InvalidOrder('shift must end after it starts');
  if (s.end - s.start > 12 * HOUR) throw new InvalidOrder('a shift is at most 12 hours');
  if (!s.site) throw new InvalidOrder('site is required');
}

export function shiftHours(s: Pick<ShiftSpec, 'start' | 'end'>): number {
  return (s.end - s.start) / HOUR;
}

/** Inside the cut-off, cutting workers costs the customer the agreed minimum hours per worker. */
export function lateCancelFee(order: ShiftOrder, workersRemoved: number, at: number, b: Business): number {
  if (workersRemoved <= 0 || at < order.start - b.cutoffHours * HOUR) return 0;
  return Math.round(workersRemoved * b.lateCancelBillableHours * order.rateCents);
}

export function applyChange(
  order: ShiftOrder,
  change: Amendment['change'],
  at: number,
  version: number,
  origin: string,
  b: Business,
): ShiftOrder {
  if (order.status === 'CANCELLED' || order.status === 'COMPLETED') return order;
  if (change.cancelled) {
    const fee = lateCancelFee(order, order.headcount, at, b);
    return {
      ...order,
      status: 'CANCELLED',
      lateCancelFeeCents: order.lateCancelFeeCents + fee,
      amendments: [...order.amendments, { at, version, change, feeCents: fee, origin }],
    };
  }
  const next: ShiftOrder = { ...order, ...stripUndefined(change) };
  validateSpec(next, b);
  const fee = lateCancelFee(order, order.headcount - next.headcount, at, b);
  return {
    ...next,
    lateCancelFeeCents: order.lateCancelFeeCents + fee,
    amendments: [...order.amendments, { at, version, change, feeCents: fee, origin }],
  };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && k !== 'cancelled')) as Partial<T>;
}
