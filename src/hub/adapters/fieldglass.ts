/**
 * Fieldglass-style flat-file export: a full snapshot of the customer's job postings, delivered on a
 * schedule. The snapshot has no revisions, so the differ assigns the snapshot sequence as the
 * version and emits only what changed. A posting missing from one snapshot is NOT a cancellation
 * (exports are sometimes partial, filled postings drop out); only an explicit status is.
 */
import { roleForTitle, RoleDictionary } from '../../domain/roles';
import { ExternalEvent, Rejected } from '../events';
import { parseCsv } from './csv-core';

const HEADER = ['Job Posting ID', 'Status', 'Site', 'Job Title', 'Start', 'End', 'Positions', 'Bill Rate'];

export class FieldglassDiffer {
  private last = new Map<string, string>(); // posting id -> row fingerprint
  public absent = 0;

  constructor(
    private customerId: string,
    private roles: RoleDictionary,
  ) {}

  ingest(seq: number, csv: string, now: number): Array<ExternalEvent | Rejected> {
    const rows = parseCsv(csv, ',');
    const head = rows.shift() ?? [];
    if (HEADER.some((h, i) => head[i]?.trim() !== h)) {
      return [{ source: 'vms:fieldglass', customerId: this.customerId, ref: '*', reason: 'unexpected header', raw: head.join(',') }];
    }
    const out: Array<ExternalEvent | Rejected> = [];
    const seen = new Set<string>();
    for (const r of rows) {
      if (r.length < HEADER.length) continue;
      const [id, status, site, title, start, end, positions, rate] = r.map((x) => x.trim());
      seen.add(id);
      const fp = r.join('|');
      if (this.last.get(id) === fp) continue; // unchanged since the last snapshot
      this.last.set(id, fp);
      const base = { source: 'vms:fieldglass' as const, customerId: this.customerId, ref: id };
      if (status === 'Cancelled') {
        out.push({ ...base, version: seq, kind: 'cancel', receivedAt: now });
        continue;
      }
      if (status !== 'Open') continue;
      const role = roleForTitle(title, this.roles);
      if (!role) {
        out.push({ ...base, reason: `unknown job title "${title}"`, raw: fp });
        continue;
      }
      out.push({
        ...base,
        version: seq,
        kind: 'upsert',
        spec: { site, role, start: Date.parse(start), end: Date.parse(end), headcount: Number(positions) },
        quotedRateCents: Math.round(Number(rate) * 100),
        receivedAt: now,
      });
    }
    for (const id of this.last.keys()) if (!seen.has(id)) this.absent++;
    return out;
  }
}
