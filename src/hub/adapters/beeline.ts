/**
 * Beeline-style REST/webhook requisitions (JSON). Each notification carries the requisition's full
 * state and a revision; notifications can arrive twice and out of order.
 */
import { roleForTitle, RoleDictionary } from '../../domain/roles';
import { ExternalEvent, Rejected } from '../events';

export interface BeelineRequisition {
  requisitionId: string;
  revision: number;
  status: 'OPEN' | 'CANCELLED' | 'FILLED';
  site: string;
  jobTitle: string;
  startUtc: string;
  endUtc: string;
  positions: number;
  billRate: number; // EUR per hour, decimal
  updatedAt?: string;
}

export function fromBeeline(customerId: string, r: BeelineRequisition, roles: RoleDictionary, now: number): ExternalEvent | Rejected {
  const base = { source: 'vms:beeline' as const, customerId, ref: r.requisitionId };
  const changedAt = r.updatedAt ? Date.parse(r.updatedAt) : undefined;
  if (r.status === 'CANCELLED') return { ...base, version: r.revision, kind: 'cancel', receivedAt: now, changedAt };
  const role = roleForTitle(r.jobTitle, roles);
  if (!role) return { ...base, reason: `unknown job title "${r.jobTitle}"`, raw: JSON.stringify(r) };
  return {
    ...base,
    version: r.revision,
    kind: 'upsert',
    spec: { site: r.site, role, start: Date.parse(r.startUtc), end: Date.parse(r.endUtc), headcount: r.positions },
    quotedRateCents: Math.round(r.billRate * 100),
    receivedAt: now,
    changedAt,
  };
}
