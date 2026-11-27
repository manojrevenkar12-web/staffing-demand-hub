/**
 * A customer's own order file on SFTP, the German way: semicolons, `05.12.2026`, `06:00`, `24,50`,
 * a BOM, and the whole file re-sent whenever anything changes. Each file has a sequence number
 * (its timestamp); unchanged rows are skipped, changed rows become upserts with that version.
 */
import { berlin } from '../../domain/berlin-time';
import { HOUR } from '../../domain/order';
import { roleForTitle, RoleDictionary } from '../../domain/roles';
import { ExternalEvent, Rejected } from '../events';
import { parseCsv } from './csv-core';

export const SFTP_HEADER = ['Auftragsnummer', 'Standort', 'Tätigkeit', 'Datum', 'Von', 'Bis', 'Anzahl', 'Stundensatz', 'Status'];

export function germanDecimal(s: string): number {
  const t = s.trim().replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Error(`not a number: ${s}`);
  return n;
}

export function germanDateTime(date: string, time: string): number {
  const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) throw new Error(`bad date/time ${date} ${time}`);
  return berlin(+d[3], +d[2], +d[1], +t[1], +t[2]);
}

export class SftpCsvImporter {
  private last = new Map<string, string>();

  constructor(
    private customerId: string,
    private roles: RoleDictionary,
  ) {}

  ingest(seq: number, text: string, now: number): Array<ExternalEvent | Rejected> {
    const rows = parseCsv(text, ';');
    const head = (rows.shift() ?? []).map((h) => h.trim());
    const idx = Object.fromEntries(SFTP_HEADER.map((h) => [h, head.indexOf(h)]));
    if (Object.values(idx).some((i) => i < 0)) {
      return [{ source: 'sftp:csv', customerId: this.customerId, ref: '*', reason: 'missing columns', raw: head.join(';') }];
    }
    const out: Array<ExternalEvent | Rejected> = [];
    for (const r of rows) {
      const get = (h: string) => (r[idx[h]] ?? '').trim();
      const ref = get('Auftragsnummer');
      if (!ref) continue;
      const fp = r.join(';');
      if (this.last.get(ref) === fp) continue;
      this.last.set(ref, fp);
      const base = { source: 'sftp:csv' as const, customerId: this.customerId, ref };
      if (/^storn/i.test(get('Status'))) {
        out.push({ ...base, version: seq, kind: 'cancel', receivedAt: now });
        continue;
      }
      try {
        const role = roleForTitle(get('Tätigkeit'), this.roles);
        if (!role) throw new Error(`unknown Tätigkeit "${get('Tätigkeit')}"`);
        const start = germanDateTime(get('Datum'), get('Von'));
        let end = germanDateTime(get('Datum'), get('Bis'));
        if (end <= start) end += 24 * HOUR; // night shift into the next day
        out.push({
          ...base,
          version: seq,
          kind: 'upsert',
          spec: { site: get('Standort'), role, start, end, headcount: Number(get('Anzahl')) },
          quotedRateCents: Math.round(germanDecimal(get('Stundensatz')) * 100),
          receivedAt: now,
        });
      } catch (e) {
        out.push({ ...base, reason: (e as Error).message, raw: fp });
      }
    }
    return out;
  }
}
