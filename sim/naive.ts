/**
 * The baseline: integrations the way they often start, one quick importer per channel.
 *  - VMS notifications: revision 1 creates an order, later ones overwrite by reference in arrival
 *    order; a change for an unknown reference is dropped;
 *  - snapshots: an order missing from the latest export is taken as cancelled;
 *  - customer files: rows upserted by reference; the Status column is not read; `24,50` goes
 *    through parseFloat;
 *  - emails are typed in by an account manager; no cut-off fees; invoices use our hours.
 */
import { ShiftSpec } from '../src/domain/order';
import { BeelineRequisition } from '../src/hub/adapters/beeline';
import { parseCsv } from '../src/hub/adapters/csv-core';
import { germanDateTime } from '../src/hub/adapters/sftp-csv';
import { roleForTitle, RoleDictionary } from '../src/domain/roles';
import { Delivery, World } from './world';

interface NaiveOrder extends ShiftSpec {
  key: string;
  rateCents: number;
  cancelled: boolean;
}

export class NaiveDesign {
  name = 'naive';
  orders: NaiveOrder[] = [];
  opsMinutes = 0;
  emailsManual = 0;
  emailTypos = 0;

  constructor(
    private w: World,
    private roles: RoleDictionary,
    private manualEntryMinutes: number,
  ) {}

  private find(key: string) {
    return this.orders.find((o) => o.key === key);
  }

  async deliver(d: Delivery): Promise<void> {
    if (d.kind === 'beeline') return this.beeline(d.payload);
    if (d.kind === 'fieldglass') return this.fieldglass(d.csv);
    if (d.kind === 'sftp') return this.sftp(d.csv);
    if (d.kind === 'portal') {
      const o = this.find(d.trueId);
      if (d.op === 'place') this.orders.push({ ...d.spec!, key: d.trueId, rateCents: this.w.rateCards[d.spec!.role], cancelled: false });
      else if (o && d.op === 'cancel') o.cancelled = true;
      else if (o) Object.assign(o, d.spec);
      return;
    }
    // email: an account manager reads it and types the order in
    const truth = this.w.byId.get(d.trueId)!.versions[0].spec;
    this.emailsManual++;
    this.opsMinutes += this.manualEntryMinutes;
    const typo = this.w.luck.u('typo', d.trueId) < this.w.cfg.email.manualTypoRate;
    if (typo) this.emailTypos++;
    this.orders.push({
      ...truth,
      headcount: typo ? truth.headcount + 1 : truth.headcount,
      key: d.trueId,
      rateCents: this.w.rateCards[truth.role],
      cancelled: false,
    });
  }

  private beeline(r: BeelineRequisition) {
    const spec = () => ({
      site: r.site,
      role: roleForTitle(r.jobTitle, this.roles) ?? 'picker',
      start: Date.parse(r.startUtc),
      end: Date.parse(r.endUtc),
      headcount: r.positions,
    });
    if (r.revision === 1 && r.status === 'OPEN') {
      this.orders.push({ ...spec(), key: r.requisitionId, rateCents: Math.round(r.billRate * 100), cancelled: false });
      return;
    }
    const o = this.find(r.requisitionId);
    if (!o) return; // change for an order we do not know yet: dropped
    if (r.status === 'CANCELLED') o.cancelled = true;
    else Object.assign(o, spec(), { cancelled: false });
  }

  private fieldglass(csv: string) {
    const rows = parseCsv(csv, ',').slice(1);
    const seen = new Set<string>();
    for (const [id, status, site, title, start, end, positions, rate] of rows) {
      seen.add(id);
      const o = this.orders.find((x) => x.key === id && !x.cancelled) ?? null;
      if (status === 'Cancelled') {
        if (o) o.cancelled = true;
        continue;
      }
      const spec = {
        site,
        role: roleForTitle(title, this.roles) ?? 'picker',
        start: Date.parse(start),
        end: Date.parse(end),
        headcount: Number(positions),
      };
      if (o) Object.assign(o, spec);
      else this.orders.push({ ...spec, key: id, rateCents: Math.round(Number(rate) * 100), cancelled: false }); // new, or back after a gap
    }
    const customer = rows[0]?.[0]?.split('-')[0];
    for (const o of this.orders) if (customer && o.key.startsWith(`${customer}-`) && !seen.has(o.key) && !o.cancelled) o.cancelled = true; // gone from the export
  }

  private sftp(csv: string) {
    const rows = parseCsv(csv.replace(/^\uFEFF/, ''), ';').slice(1);
    for (const r of rows) {
      const [ref, site, title, date, from, to, count, rate] = r;
      const start = germanDateTime(date, from);
      let end = germanDateTime(date, to);
      if (end <= start) end += 24 * 3_600_000;
      const spec = { site, role: roleForTitle(title, this.roles) ?? 'picker', start, end, headcount: Number(count) };
      const o = this.find(ref);
      if (o) Object.assign(o, spec);
      else this.orders.push({ ...spec, key: ref, rateCents: Math.round(parseFloat(rate) * 100), cancelled: false });
    }
  }

  async active(trueId: string) {
    return this.orders.filter((o) => o.key === trueId && !o.cancelled).map((o) => ({ ...o, lateCancelFeeCents: 0 }));
  }

  async feesBilled(_trueId: string) {
    return 0;
  }

  async tick(_now: number) {}
}
