/**
 * Before an invoice goes out, the hours we pay workers (app check-in/out) are compared with the
 * hours the customer approved in their system, and the rate with the rate on the order. Lines
 * that disagree beyond the tolerance are held and resolved with the customer first, instead of
 * coming back as a disputed invoice weeks later.
 */
import { Business } from '../config';
import { ShiftOrder } from '../domain/order';

export interface TimesheetLine {
  workerId: string;
  ourMinutes: number;
  customerApprovedMinutes: number | null; // null: not approved yet
}

export interface InvoiceCheck {
  orderId: string;
  ready: Array<{ workerId: string; minutes: number; amountCents: number }>;
  held: Array<{ workerId: string; reason: string }>;
  lateCancelFeeCents: number;
}

export function reconcile(order: ShiftOrder, lines: TimesheetLine[], b: Business, customerRateCents?: number): InvoiceCheck {
  const out: InvoiceCheck = { orderId: order.id, ready: [], held: [], lateCancelFeeCents: order.lateCancelFeeCents };
  const rateProblem = customerRateCents !== undefined && customerRateCents !== order.rateCents;
  for (const l of lines) {
    if (rateProblem) {
      out.held.push({ workerId: l.workerId, reason: `rate: customer ${customerRateCents}, order ${order.rateCents}` });
    } else if (l.customerApprovedMinutes === null) {
      out.held.push({ workerId: l.workerId, reason: 'not approved by the customer yet' });
    } else if (Math.abs(l.ourMinutes - l.customerApprovedMinutes) > b.timesheetToleranceMinutes) {
      out.held.push({ workerId: l.workerId, reason: `hours: ours ${l.ourMinutes} min, customer ${l.customerApprovedMinutes} min` });
    } else {
      const minutes = l.customerApprovedMinutes;
      out.ready.push({ workerId: l.workerId, minutes, amountCents: Math.round((minutes / 60) * order.rateCents) });
    }
  }
  return out;
}
