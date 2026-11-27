/**
 * Ground truth for a simulated two months of staffing demand, and the raw traffic each channel
 * produces from it: Beeline-style requisition notifications, Fieldglass-style snapshots, German
 * SFTP files, portal actions and order emails. Only sim/ reads config/world.json.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/config';
import { berlin, berlinParts } from '../src/domain/berlin-time';
import { HOUR, ShiftSpec } from '../src/domain/order';
import { BeelineRequisition } from '../src/hub/adapters/beeline';
import { Luck } from './rng';

export const DAY = 24 * HOUR;
export type Channel = 'beeline' | 'fieldglass' | 'sftp' | 'portal' | 'email';

export interface WorldCfg {
  weeks: number;
  customers: Record<Channel, number>;
  ordersPerCustomerWeek: [number, number];
  leadDays: [number, number];
  shiftStarts: number[];
  shiftHours: [number, number];
  headcount: [number, number];
  amendRate: number;
  secondAmendRate: number;
  cancelRate: number;
  lateCancelShare: number;
  staleRateShare: number;
  timesheetDisagreeRate: number;
  beeline: { duplicate: number; delayMedianMin: number; delaySigma: number; veryLateShare: number; veryLateHours: number };
  fieldglass: { snapshotEveryHours: number; rowMissingRate: number };
  sftp: { resendWithinMin: number };
  email: { ambiguousShare: number; manualTypoRate: number };
  seeds: { dev: number[]; heldout: number[] };
}

export function loadWorldCfg(): WorldCfg {
  return JSON.parse(readFileSync(join(repoRoot(), 'config', 'world.json'), 'utf8')) as WorldCfg;
}

export interface Customer {
  id: string;
  channel: Channel;
  sites: string[];
  roles: string[];
}

export interface Version {
  at: number;
  spec: ShiftSpec;
  cancelled: boolean;
}

export interface TrueOrder {
  id: string;
  customer: Customer;
  versions: Version[];
  quotedRateCents: number;
  disagreeHours: boolean;
  ambiguousEmail: boolean;
}

/** `reflects` lists the order versions a delivery carries: the oracle's view of what was knowable when. */
type Reflects = { reflects: Array<[string, number]> };
export type Delivery = Reflects &
  (
    | { at: number; kind: 'beeline'; customer: Customer; payload: BeelineRequisition }
    | { at: number; kind: 'fieldglass'; customer: Customer; seq: number; csv: string }
    | { at: number; kind: 'sftp'; customer: Customer; seq: number; csv: string }
    | { at: number; kind: 'portal'; customer: Customer; trueId: string; op: 'place' | 'amend' | 'cancel'; spec?: ShiftSpec }
    | { at: number; kind: 'email'; customer: Customer; trueId: string; messageId: string; text: string }
  );

const SITE_NAMES = ['Halle 3', 'Lager Nord', 'Lager Süd', 'Filiale Mitte', 'Filiale Ost', 'Messehalle', 'Hub Tegel', 'Zentrallager'];
export const GERMAN_TITLE: Record<string, string> = {
  picker: 'Kommissionierer',
  packer: 'Lagerhelfer',
  forklift: 'Staplerfahrer',
  server: 'Servicekraft',
  kitchen: 'Küchenhilfe',
  cashier: 'Kassierer',
  merchandiser: 'Verräumer',
  event: 'Eventhelfer',
};
const ENGLISH_TITLE: Record<string, string> = {
  picker: 'pickers',
  packer: 'packers',
  forklift: 'forklift drivers',
  server: 'servers',
  kitchen: 'kitchen help',
  cashier: 'cashiers',
  merchandiser: 'merchandisers',
  event: 'event staff',
};
const WORDS = ['', 'ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf'];
const WEEKDAY_DE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONTH_EN = [
  '',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const pad = (n: number) => String(n).padStart(2, '0');
export const T0 = berlin(2027, 1, 4, 0, 0); // a Monday

export class World {
  luck: Luck;
  customers: Customer[] = [];
  orders: TrueOrder[] = [];
  byId = new Map<string, TrueOrder>();
  rateCards: Record<string, number>;

  constructor(
    public seed: number,
    public cfg: WorldCfg,
    rateCards: Record<string, number>,
  ) {
    this.luck = new Luck(seed);
    this.rateCards = rateCards;
    const L = this.luck;
    const roles = Object.keys(rateCards);
    let n = 0;
    for (const ch of Object.keys(cfg.customers) as Channel[]) {
      for (let i = 0; i < cfg.customers[ch]; i++) {
        const id = `c${String(++n).padStart(2, '0')}`;
        const nSites = L.int(1, 3, 'sites', id);
        const sites = [...new Set(Array.from({ length: nSites }, (_, k) => L.pick(SITE_NAMES, 'site', id, k)))];
        const rs = [...new Set(Array.from({ length: 3 }, (_, k) => L.pick(roles, 'role', id, k)))];
        this.customers.push({ id, channel: ch, sites, roles: rs });
      }
    }
    for (const c of this.customers) {
      for (let w = 0; w < cfg.weeks; w++) {
        const k = L.int(cfg.ordersPerCustomerWeek[0], cfg.ordersPerCustomerWeek[1], 'n', c.id, w);
        for (let j = 0; j < k; j++) this.makeOrder(c, w, j);
      }
    }
    this.orders.sort((a, b) => a.versions[0].at - b.versions[0].at);
  }

  private makeOrder(c: Customer, w: number, j: number) {
    const L = this.luck;
    const id = `${c.id}-${w}-${j}`;
    const created = T0 + w * 7 * DAY + L.int(0, 4, 'd', id) * DAY + L.int(8, 17, 'h', id) * HOUR + L.int(0, 59, 'm', id) * 60000;
    const lead = L.int(this.cfg.leadDays[0], this.cfg.leadDays[1], 'lead', id);
    const p = berlinParts(created + lead * DAY);
    const start = berlin(p.year, p.month, p.day, L.pick(this.cfg.shiftStarts, 'start', id));
    const hours = L.int(this.cfg.shiftHours[0], this.cfg.shiftHours[1], 'hours', id);
    const role = L.pick(c.roles, 'r', id);
    const spec: ShiftSpec = {
      site: L.pick(c.sites, 's', id),
      role,
      start,
      end: start + hours * HOUR,
      headcount: L.int(this.cfg.headcount[0], this.cfg.headcount[1], 'hc', id),
    };
    const versions: Version[] = [{ at: created, spec, cancelled: false }];
    const changeAt = (k: string) => {
      const late = L.u('late', id, k) < this.cfg.lateCancelShare;
      const lo = late ? start - 23 * HOUR : created + HOUR;
      const hi = late ? start - 4 * HOUR : start - 25 * HOUR;
      const at = lo >= hi ? start - 5 * HOUR : lo + L.u('at', id, k) * (hi - lo);
      return Math.max(at, created + 15 * 60_000); // a change never precedes the order itself
    };
    if (L.u('amend', id) < this.cfg.amendRate) {
      for (const k of L.u('amend2', id) < this.cfg.secondAmendRate ? ['a1', 'a2'] : ['a1']) {
        const prev = versions[versions.length - 1].spec;
        const next = { ...prev };
        if (L.u('what', id, k) < 0.7) next.headcount = Math.max(1, prev.headcount + L.pick([-5, -3, -2, -1, 1, 2, 3, 5], 'dh', id, k));
        else {
          const shift = L.pick([-2, -1, 1, 2], 'dt', id, k) * HOUR;
          next.start += shift;
          next.end += shift;
        }
        versions.push({ at: changeAt(k), spec: next, cancelled: false });
      }
    }
    if (L.u('cancel', id) < this.cfg.cancelRate) {
      versions.push({ at: changeAt('c'), spec: versions[versions.length - 1].spec, cancelled: true });
    }
    versions.sort((a, b) => a.at - b.at);
    const cut = versions.findIndex((v) => v.cancelled);
    if (cut >= 0) versions.length = cut + 1; // nothing changes after a cancellation
    for (let i = 1; i < versions.length; i++) if (versions[i].cancelled) versions[i].spec = versions[i - 1].spec;
    const vms = c.channel === 'beeline' || c.channel === 'fieldglass' || c.channel === 'sftp';
    const rate = this.rateCards[role];
    const o: TrueOrder = {
      id,
      customer: c,
      versions,
      quotedRateCents: vms && L.u('stale', id) < this.cfg.staleRateShare ? Math.round(rate * 0.95) : rate,
      disagreeHours: L.u('ts', id) < this.cfg.timesheetDisagreeRate,
      ambiguousEmail: c.channel === 'email' && L.u('amb', id) < this.cfg.email.ambiguousShare,
    };
    this.orders.push(o);
    this.byId.set(id, o);
  }

  stateAt(o: TrueOrder, t: number): Version {
    let v = o.versions[0];
    for (const x of o.versions) if (x.at <= t) v = x;
    return v;
  }

  dispatchAt(o: TrueOrder): number {
    return this.stateAt(o, o.versions[o.versions.length - 1].at).spec.start - 2 * HOUR;
  }

  /** Cut-off fees the customer owes under the contract, from the customer's own change times. */
  feesOwed(o: TrueOrder, cutoffHours: number, billableHours: number): number {
    let fee = 0;
    for (let i = 1; i < o.versions.length; i++) {
      const prev = o.versions[i - 1];
      const v = o.versions[i];
      if (v.at < prev.spec.start - cutoffHours * HOUR) continue;
      const removed = v.cancelled ? prev.spec.headcount : prev.spec.headcount - v.spec.headcount;
      if (removed > 0) fee += Math.round(removed * billableHours * this.rateCards[prev.spec.role]);
      if (v.cancelled) break;
    }
    return fee;
  }

  // --- channel traffic ------------------------------------------------------------------------
  deliveries(): Delivery[] {
    const out: Delivery[] = [];
    const L = this.luck;
    const bc = this.cfg.beeline;
    for (const o of this.orders) {
      const c = o.customer;
      o.versions.forEach((v, i) => {
        if (c.channel === 'beeline') {
          const payload: BeelineRequisition = {
            requisitionId: o.id,
            revision: i + 1,
            status: v.cancelled ? 'CANCELLED' : 'OPEN',
            site: v.spec.site,
            jobTitle: GERMAN_TITLE[v.spec.role],
            startUtc: new Date(v.spec.start).toISOString(),
            endUtc: new Date(v.spec.end).toISOString(),
            positions: v.spec.headcount,
            billRate: o.quotedRateCents / 100,
            updatedAt: new Date(v.at).toISOString(),
          };
          const delay = (k: string) =>
            L.u('vlate', o.id, i, k) < bc.veryLateShare
              ? bc.veryLateHours * HOUR
              : bc.delayMedianMin * 60000 * Math.exp(bc.delaySigma * L.normal('bd', o.id, i, k));
          out.push({ at: v.at + delay('a'), kind: 'beeline', customer: c, payload, reflects: [[o.id, i]] });
          if (L.u('dup', o.id, i) < bc.duplicate)
            out.push({ at: v.at + delay('b'), kind: 'beeline', customer: c, payload, reflects: [[o.id, i]] });
        } else if (c.channel === 'portal' || (c.channel === 'email' && i > 0)) {
          out.push({
            at: v.at,
            kind: 'portal',
            customer: c,
            trueId: o.id,
            op: i === 0 ? 'place' : v.cancelled ? 'cancel' : 'amend',
            spec: v.spec,
            reflects: [[o.id, i]],
          });
        } else if (c.channel === 'email' && i === 0) {
          out.push({
            at: v.at,
            kind: 'email',
            customer: c,
            trueId: o.id,
            messageId: `m-${o.id}`,
            text: this.email(o),
            reflects: [[o.id, 0]],
          });
        }
      });
    }
    // Fieldglass snapshots on a schedule; SFTP files after every change
    const horizon = T0 + (this.cfg.weeks * 7 + this.cfg.leadDays[1] + 2) * DAY;
    for (const c of this.customers.filter((x) => x.channel === 'fieldglass')) {
      const mine = this.orders.filter((o) => o.customer.id === c.id);
      let seq = 0;
      for (let t = T0; t < horizon; t += this.cfg.fieldglass.snapshotEveryHours * HOUR) {
        seq++;
        const rows = ['Job Posting ID,Status,Site,Job Title,Start,End,Positions,Bill Rate'];
        const reflects: Array<[string, number]> = [];
        for (const o of mine) {
          if (o.versions[0].at > t) continue;
          const v = this.stateAt(o, t);
          if (v.spec.start < t - 12 * HOUR) continue;
          if (L.u('fgmiss', o.id, seq) < this.cfg.fieldglass.rowMissingRate) continue; // a partial export
          reflects.push([o.id, o.versions.indexOf(v)]);
          rows.push(
            [
              o.id,
              v.cancelled ? 'Cancelled' : 'Open',
              v.spec.site,
              GERMAN_TITLE[v.spec.role],
              new Date(v.spec.start).toISOString(),
              new Date(v.spec.end).toISOString(),
              v.spec.headcount,
              (o.quotedRateCents / 100).toFixed(2),
            ].join(','),
          );
        }
        out.push({ at: t, kind: 'fieldglass', customer: c, seq, csv: rows.join('\n'), reflects });
      }
    }
    for (const c of this.customers.filter((x) => x.channel === 'sftp')) {
      const mine = this.orders.filter((o) => o.customer.id === c.id);
      const changes = mine.flatMap((o) => o.versions.map((v) => v.at)).sort((a, b) => a - b);
      changes.forEach((at, k) => {
        const t = at + L.u('sftp', c.id, k) * this.cfg.sftp.resendWithinMin * 60000;
        const reflects: Array<[string, number]> = [];
        const rows = ['\uFEFFAuftragsnummer;Standort;Tätigkeit;Datum;Von;Bis;Anzahl;Stundensatz;Status'];
        for (const o of mine) {
          if (o.versions[0].at > at) continue;
          const v = this.stateAt(o, at);
          if (v.spec.start < at) continue;
          reflects.push([o.id, o.versions.indexOf(v)]);
          const s = berlinParts(v.spec.start);
          const e = berlinParts(v.spec.end);
          rows.push(
            [
              o.id,
              v.spec.site,
              GERMAN_TITLE[v.spec.role],
              `${pad(s.day)}.${pad(s.month)}.${s.year}`,
              `${pad(s.hour)}:${pad(s.minute)}`,
              `${pad(e.hour)}:${pad(e.minute)}`,
              v.spec.headcount,
              (o.quotedRateCents / 100).toFixed(2).replace('.', ','),
              v.cancelled ? 'storniert' : 'aktiv',
            ].join(';'),
          );
        }
        out.push({ at: t, kind: 'sftp', customer: c, seq: k + 1, csv: rows.join('\r\n'), reflects });
      });
    }
    return out.sort((a, b) => a.at - b.at);
  }

  email(o: TrueOrder): string {
    const L = this.luck;
    const s = o.versions[0].spec;
    const st = berlinParts(s.start);
    const en = berlinParts(s.end);
    const multiSite = o.customer.sites.length > 1;
    const n = s.headcount <= 12 && L.u('word', o.id) < 0.3 ? WORDS[s.headcount] : String(s.headcount);
    const t = `${st.hour}`;
    const t2 = `${en.hour}`;
    const site = o.customer.sites.length === 1 && L.u('nosite', o.id) < 0.5 ? '' : ` in ${s.site}`;
    if (o.ambiguousEmail) {
      const v = L.int(0, 2, 'ambv', o.id);
      if (v === 0)
        return `Hallo, wir bräuchten vielleicht ${n} ${GERMAN_TITLE[s.role]}${site} am ${pad(st.day)}.${pad(st.month)}., Zeit folgt noch.`;
      if (v === 1)
        return `Hi, könnt ihr ca. ${n} ${GERMAN_TITLE[s.role]} am ${pad(st.day)}.${pad(st.month)}. von ${t} bis ${t2} Uhr schicken?`;
      return `Hallo, bitte ${n} ${GERMAN_TITLE[s.role]} am ${pad(st.day)}.${pad(st.month)}. von ${t} bis ${t2} Uhr${multiSite ? '' : site}.`;
    }
    const v = L.int(0, 2, 'tmpl', o.id);
    if (v === 0)
      return `Hallo zusammen,\nwir benötigen am ${pad(st.day)}.${pad(st.month)}. ${n} ${GERMAN_TITLE[s.role]}${site} von ${t} bis ${t2} Uhr.\nViele Grüße`;
    if (v === 1)
      return `Guten Tag, für ${WEEKDAY_DE[st.weekday]}, den ${pad(st.day)}.${pad(st.month)}.${st.year} bitte ${n} ${GERMAN_TITLE[s.role]}${site ? `, ${s.site}` : ''}, ${pad(st.hour)}:00–${pad(en.hour)}:00. Danke!`;
    const ampm = (h: number) => (h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`);
    return `Hi team, please send ${s.headcount} ${ENGLISH_TITLE[s.role]}${site ? ` to ${s.site}` : ''} on ${st.day} ${MONTH_EN[st.month]}, ${ampm(st.hour)} to ${ampm(en.hour)}. Thanks`;
  }
}
