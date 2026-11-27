import { describe, expect, it } from 'vitest';
import { berlinParts } from '../../src/domain/berlin-time';
import { fromBeeline } from '../../src/hub/adapters/beeline';
import { FieldglassDiffer } from '../../src/hub/adapters/fieldglass';
import { germanDateTime, germanDecimal, SftpCsvImporter } from '../../src/hub/adapters/sftp-csv';
import { ExternalEvent } from '../../src/hub/events';
import { b, req, roles, START } from '../helpers/fixtures';

const FG_HEAD = 'Job Posting ID,Status,Site,Job Title,Start,End,Positions,Bill Rate';
const row = (id: string, status: string, positions: number) =>
  `${id},${status},DC Köln,Staplerfahrer,2026-12-07T05:00:00Z,2026-12-07T13:00:00Z,${positions},${(b.rateCards.forklift / 100).toFixed(2)}`;

describe('Beeline requisitions', () => {
  it('maps a requisition to an upsert with the rate in cents', () => {
    const e = fromBeeline('acme', req(3, { updatedAt: '2026-12-05T10:00:00Z' }), roles, 1) as ExternalEvent;
    expect(e).toMatchObject({ source: 'vms:beeline', ref: 'REQ-1', version: 3, kind: 'upsert', quotedRateCents: b.rateCards.picker });
    expect(e.spec).toMatchObject({ role: 'picker', start: START, headcount: 10 });
    expect(e.changedAt).toBe(Date.parse('2026-12-05T10:00:00Z'));
  });
  it('turns CANCELLED into a cancel and an unknown title into a rejection', () => {
    expect(fromBeeline('acme', req(4, { status: 'CANCELLED' }), roles, 1)).toMatchObject({ kind: 'cancel', version: 4 });
    expect(fromBeeline('acme', req(1, { jobTitle: 'Pilot' }), roles, 1)).toMatchObject({ reason: 'unknown job title "Pilot"' });
  });
});

describe('Fieldglass snapshot differ', () => {
  it('emits only changes, and a row missing from a snapshot is not a cancellation', () => {
    const d = new FieldglassDiffer('acme', roles);
    expect(d.ingest(1, [FG_HEAD, row('FG-1', 'Open', 4), row('FG-2', 'Open', 2)].join('\n'), 0)).toHaveLength(2);
    expect(d.ingest(2, [FG_HEAD, row('FG-1', 'Open', 4)].join('\n'), 0)).toEqual([]); // FG-2 dropped out of a partial export
    expect(d.absent).toBe(1);
    const third = d.ingest(3, [FG_HEAD, row('FG-1', 'Open', 6), row('FG-2', 'Cancelled', 2)].join('\n'), 0);
    expect(third.map((e) => [e.ref, (e as ExternalEvent).kind, (e as ExternalEvent).version])).toEqual([
      ['FG-1', 'upsert', 3],
      ['FG-2', 'cancel', 3],
    ]);
  });
  it('rejects a file whose header changed instead of guessing columns', () => {
    const d = new FieldglassDiffer('acme', roles);
    expect(d.ingest(1, 'ID,Status\nFG-1,Open', 0)).toEqual([expect.objectContaining({ reason: 'unexpected header' })]);
  });
});

describe('German SFTP CSV', () => {
  const head = '﻿Auftragsnummer;Standort;Tätigkeit;Datum;Von;Bis;Anzahl;Stundensatz;Status';
  it('parses German decimals and Berlin local dates', () => {
    expect(germanDecimal('1.234,50')).toBe(1234.5);
    expect(() => germanDecimal('abc')).toThrow();
    expect(berlinParts(germanDateTime('07.12.2026', '06:00'))).toMatchObject({ day: 7, month: 12, hour: 6 });
  });
  it('reads a file with a BOM, handles night shifts and storniert, skips unchanged rows', () => {
    const imp = new SftpCsvImporter('rewe', roles);
    const f1 = [
      head,
      'A-1;Lager Nord;Kommissionierer;07.12.2026;22:00;06:00;5;24,50;aktiv',
      'A-2;Lager Nord;Pilot;07.12.2026;06:00;14:00;1;24,50;aktiv',
    ].join('\r\n');
    const [a1, a2] = imp.ingest(1, f1, 0);
    const e = a1 as ExternalEvent;
    expect((e.spec!.end - e.spec!.start) / 3_600_000).toBe(8);
    expect(e.quotedRateCents).toBe(2450);
    expect(a2).toMatchObject({ reason: 'unknown Tätigkeit "Pilot"' });
    const f2 = [head, 'A-1;Lager Nord;Kommissionierer;07.12.2026;22:00;06:00;5;24,50;storniert'].join('\r\n');
    expect(imp.ingest(2, f2, 0)).toEqual([expect.objectContaining({ ref: 'A-1', kind: 'cancel', version: 2 })]);
    expect(imp.ingest(3, f2, 0)).toEqual([]);
  });
});
