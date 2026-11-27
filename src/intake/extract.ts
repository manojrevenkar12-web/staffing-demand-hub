/**
 * Turns an order email (German or English) into shift drafts. Deterministic and explainable:
 * every field records the text it came from and how sure the rule is. An LLM extractor can sit
 * behind the same interface; its output goes through the same validation and grounding checks.
 */
import { berlin, berlinParts } from '../domain/berlin-time';
import { HOUR } from '../domain/order';
import { RoleDictionary } from '../domain/roles';

export interface Draft {
  site: string | null;
  role: string;
  headcount: number | null;
  start: number | null;
  end: number | null;
  confidence: number;
  notes: string[];
  evidence: Record<string, string>;
}

export interface IntakeContext {
  receivedAt: number;
  sites: string[]; // the customer's known sites
}

export interface Extractor {
  extract(text: string, ctx: IntakeContext): Draft[];
}

const NUM_WORDS: Record<string, number> = {
  ein: 1,
  eine: 1,
  einen: 1,
  zwei: 2,
  drei: 3,
  vier: 4,
  fünf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  elf: 11,
  zwölf: 12,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  fünfzehn: 15,
  zwanzig: 20,
};
const MONTHS: Record<string, number> = {
  januar: 1,
  februar: 2,
  märz: 3,
  april: 4,
  mai: 5,
  juni: 6,
  juli: 7,
  august: 8,
  september: 9,
  oktober: 10,
  november: 11,
  dezember: 12,
  january: 1,
  february: 2,
  march: 3,
  may: 5,
  june: 6,
  july: 7,
  october: 10,
  december: 12,
};
const WEEKDAYS: Record<string, number> = {
  sonntag: 0,
  montag: 1,
  dienstag: 2,
  mittwoch: 3,
  donnerstag: 4,
  freitag: 5,
  samstag: 6,
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};
const HEDGES = /\b(vielleicht|eventuell|ca\.|circa|ungefähr|evtl\.?|maybe|around|approximately|roughly|tbc|noch unklar)\b|\?/i;

interface DayHit {
  y: number;
  m: number;
  d: number;
  text: string;
  conf: number;
}

function dayAfter(received: number, plus: number): DayHit {
  const p = berlinParts(received + plus * 24 * HOUR);
  return { y: p.year, m: p.month, d: p.day, text: '', conf: 1 };
}

function findDays(text: string, received: number): DayHit[] {
  const t = text.toLowerCase();
  const hits: DayHit[] = [];
  const now = berlinParts(received);
  for (const m of t.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?(?!\d)/g)) {
    let y = m[3] ? +m[3] : now.year;
    if (y < 100) y += 2000;
    if (!m[3] && (+m[2] < now.month || (+m[2] === now.month && +m[1] < now.day))) y += 1;
    hits.push({ y, m: +m[2], d: +m[1], text: m[0], conf: 1 });
  }
  for (const m of t.matchAll(
    /\b(\d{1,2})\.?\s+(januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember|january|february|march|may|june|july|october|december)\b/g,
  )) {
    const mo = MONTHS[m[2]];
    const y = mo < now.month || (mo === now.month && +m[1] < now.day) ? now.year + 1 : now.year;
    hits.push({ y, m: mo, d: +m[1], text: m[0], conf: 1 });
  }
  if (/\bübermorgen\b|\bday after tomorrow\b/.test(t)) hits.push({ ...dayAfter(received, 2), text: 'übermorgen', conf: 1 });
  else if (/\bmorgen\b|\btomorrow\b/.test(t)) hits.push({ ...dayAfter(received, 1), text: 'morgen', conf: 1 });
  for (const m of t.matchAll(
    /\b(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/g,
  )) {
    if (hits.some((h) => h.conf === 1 && h.text !== 'morgen' && h.text !== 'übermorgen')) break; // an explicit date wins
    let add = (WEEKDAYS[m[1]] - now.weekday + 7) % 7;
    if (add === 0) add = 7;
    hits.push({ ...dayAfter(received, add), text: m[0], conf: 0.95 });
  }
  const uniq = new Map<string, DayHit>();
  for (const h of hits) uniq.set(`${h.y}-${h.m}-${h.d}`, uniq.get(`${h.y}-${h.m}-${h.d}`) ?? h);
  return [...uniq.values()];
}

interface TimeHit {
  sh: number;
  sm: number;
  eh: number;
  em: number;
  text: string;
}

function findTimes(text: string): TimeHit[] {
  const out: TimeHit[] = [];
  const re = /\b(?:von\s+|from\s+)?(\d{1,2})(?::(\d{2}))?\s*(uhr|am|pm)?\s*(?:-|–|bis|to|until)\s*(\d{1,2})(?::(\d{2}))?\s*(uhr|am|pm)?/gi;
  for (const m of text.matchAll(re)) {
    let sh = +m[1];
    let eh = +m[4];
    const sAm = (m[3] ?? '').toLowerCase();
    const eAm = (m[6] ?? '').toLowerCase();
    if (sAm === 'pm' && sh < 12) sh += 12;
    if (eAm === 'pm' && eh < 12) eh += 12;
    if (sAm === 'am' && sh === 12) sh = 0;
    if (eAm === 'am' && eh === 12) eh = 0;
    if (sh > 23 || eh > 24) continue;
    const prev = text.slice(Math.max(0, (m.index ?? 0) - 1), m.index ?? 0);
    if (prev === '.') continue; // part of a date
    out.push({ sh, sm: m[2] ? +m[2] : 0, eh, em: m[5] ? +m[5] : 0, text: m[0] });
  }
  return out;
}

export class RuleExtractor implements Extractor {
  constructor(private roles: RoleDictionary) {}

  extract(text: string, ctx: IntakeContext): Draft[] {
    const lower = text.toLowerCase();
    const days = findDays(text, ctx.receivedAt);
    const times = findTimes(text);
    // blank out dates and times so their digits are not read as headcounts
    let masked = lower;
    const spans = [...days.map((d) => d.text), ...times.map((x) => x.text.toLowerCase()), ...ctx.sites.map((s) => s.toLowerCase())];
    for (const h of spans) if (h) masked = masked.split(h).join(' '.repeat(h.length));
    const roleHits: Array<{ role: string; at: number; word: string }> = [];
    for (const [role, names] of Object.entries(this.roles)) {
      for (const n of [...names].sort((a, b) => b.length - a.length)) {
        // plural endings: servers, Kassiererinnen, Helfern
        const re = new RegExp(`(^|[^\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|n|en|nen)?(?=$|[^\\p{L}])`, 'giu');
        for (const m of masked.matchAll(re)) {
          const at = (m.index ?? 0) + m[1].length;
          if (!roleHits.some((h) => Math.abs(h.at - at) < 3)) roleHits.push({ role, at, word: n });
        }
      }
    }
    roleHits.sort((a, b) => a.at - b.at);
    const siteHits = ctx.sites.filter((s) => lower.includes(s.toLowerCase()));
    const notes: string[] = [];
    let siteConf = 1;
    let site: string | null = siteHits[0] ?? null;
    if (siteHits.length > 1) {
      notes.push(`several sites mentioned: ${siteHits.join(', ')}`);
      siteConf = 0.5;
    } else if (!site && ctx.sites.length === 1) {
      site = ctx.sites[0];
      siteConf = 0.92;
      notes.push('site not named; the customer has one site');
    } else if (!site) {
      notes.push('site missing');
      siteConf = 0;
    }
    const day = days.length === 1 ? days[0] : null;
    if (days.length > 1) notes.push(`several dates: ${days.map((d) => d.text).join(', ')}`);
    if (!days.length) notes.push('date missing');
    const time = times.length === 1 ? times[0] : null;
    if (times.length > 1) notes.push('several time ranges');
    if (!times.length) notes.push('time missing');
    let start: number | null = null;
    let end: number | null = null;
    if (day && time) {
      start = berlin(day.y, day.m, day.d, time.sh, time.sm);
      end = berlin(day.y, day.m, day.d, time.eh % 24, time.em);
      if (end <= start) end += 24 * HOUR;
    }
    const hedged = HEDGES.test(text);
    if (hedged) notes.push('the request is hedged (maybe, around, a question)');
    const drafts: Draft[] = [];
    const uniqueRoles = roleHits.filter((h, i) => roleHits.findIndex((x) => x.role === h.role) === i);
    for (const h of uniqueRoles.length ? uniqueRoles : [{ role: '', at: -1, word: '' }]) {
      let headcount: number | null = null;
      let hcConf = 0;
      if (h.at >= 0) {
        const before = masked
          .slice(Math.max(0, h.at - 24), h.at)
          .trim()
          .split(/\s+/)
          .slice(-3);
        for (let i = before.length - 1; i >= 0; i--) {
          const w = before[i].replace(/[^\p{L}\d]/gu, '');
          if (/^\d{1,3}$/.test(w)) {
            headcount = +w;
            hcConf = 1;
            break;
          }
          if (NUM_WORDS[w] !== undefined) {
            headcount = NUM_WORDS[w];
            hcConf = 0.95;
            break;
          }
        }
      }
      if (headcount === null) notes.push(`headcount missing for ${h.role || 'the request'}`);
      if (!h.role) notes.push('role missing');
      const confidence = Math.min(h.role ? 1 : 0, hcConf, siteConf, day ? day.conf : 0, time ? 1 : 0, hedged ? 0.6 : 1);
      drafts.push({
        site,
        role: h.role,
        headcount,
        start,
        end,
        confidence,
        notes: [...new Set(notes)],
        evidence: { role: h.word, date: day?.text ?? '', time: time?.text ?? '', site: siteHits[0] ?? '' },
      });
    }
    return drafts;
  }
}

/** Every number an extractor returns must be visible in the email (guards a model that invents). */
export function grounded(d: Draft, text: string): boolean {
  if (d.headcount === null || d.start === null) return false;
  const t = text.toLowerCase();
  const words = Object.entries(NUM_WORDS)
    .filter(([, v]) => v === d.headcount)
    .map(([k]) => k);
  const hcSeen = new RegExp(`(^|\\D)${d.headcount}(\\D|$)`).test(t) || words.some((w) => new RegExp(`\\b${w}\\b`).test(t));
  const h = berlinParts(d.start).hour;
  const hourSeen = new RegExp(`(^|\\D)0?${h}(\\D|$)`).test(t) || new RegExp(`(^|\\D)${h > 12 ? h - 12 : h}\\s*(am|pm)`).test(t);
  return hcSeen && hourSeen;
}
