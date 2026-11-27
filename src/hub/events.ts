import { ShiftSpec, Source } from '../domain/order';

/**
 * What every channel is turned into. VMSs send the full current state of a requisition with a
 * revision number; the hub applies a revision only if it is newer than what it holds.
 */
export interface ExternalEvent {
  source: Source;
  customerId: string;
  ref: string;
  version: number;
  kind: 'upsert' | 'cancel';
  spec?: ShiftSpec;
  quotedRateCents?: number;
  receivedAt: number;
  /** when the customer made the change, if the channel says (cut-off fees use it) */
  changedAt?: number;
}

export interface Rejected {
  source: Source;
  customerId: string;
  ref: string;
  reason: string;
  raw: string;
}
