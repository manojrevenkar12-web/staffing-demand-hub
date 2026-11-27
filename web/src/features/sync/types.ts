export type HubResult = 'created' | 'amended' | 'cancelled' | 'stale' | 'held' | 'rejected' | 'unchanged';

export interface SyncHealth {
  counts: Record<HubResult, number>;
  bySource: Record<string, { counts: Record<HubResult, number>; lastAt: number | null }>;
  rejected: Array<{ source: string; customerId: string; ref: string; reason: string; raw: string }>;
}

export const RESULT_LABEL: Record<HubResult, string> = {
  created: 'created',
  amended: 'amended',
  cancelled: 'cancelled',
  unchanged: 're-sent, unchanged',
  stale: 'older revision, ignored',
  held: 'held for a person',
  rejected: 'rejected',
};

/** What the bar segments show, in order; the rest is listed but not drawn. */
export const DRAWN: HubResult[] = ['created', 'amended', 'cancelled', 'unchanged', 'stale', 'held', 'rejected'];
