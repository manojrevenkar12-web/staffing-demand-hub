import { describe, expect, it } from 'vitest';
import { berlin, berlinParts } from '../../src/domain/berlin-time';
import { loadRoles } from '../../src/domain/roles';
import { grounded, RuleExtractor } from '../../src/intake/extract';

const x = new RuleExtractor(loadRoles());
const received = berlin(2026, 12, 1, 9, 30); // Tuesday
const ctx = { receivedAt: received, sites: ['Halle 3', 'Lager Nord'] };

describe('order emails', () => {
  it('reads a German order with a date and a time range', () => {
    const [d] = x.extract('Hallo, wir brauchen am 05.12. 12 Kommissionierer in Halle 3 von 6 bis 14 Uhr. Danke!', ctx);
    expect(d.role).toBe('picker');
    expect(d.headcount).toBe(12);
    expect(d.site).toBe('Halle 3');
    expect(berlinParts(d.start!)).toMatchObject({ year: 2026, month: 12, day: 5, hour: 6 });
    expect((d.end! - d.start!) / 3_600_000).toBe(8);
    expect(d.confidence).toBe(1);
  });

  it('reads weekdays, number words and several roles', () => {
    const ds = x.extract('Für nächsten Samstag bitte zwölf Kommissionierer und 2 Staplerfahrer, Lager Nord, 06:00–14:00.', ctx);
    expect(ds.map((d) => [d.role, d.headcount])).toEqual([
      ['picker', 12],
      ['forklift', 2],
    ]);
    expect(berlinParts(ds[0].start!).weekday).toBe(6);
    expect(ds[0].confidence).toBeCloseTo(0.95);
  });

  it('reads English with am/pm', () => {
    const [d] = x.extract('Could you send 4 servers to Lager Nord on 7 December, 5pm to 11pm', ctx);
    expect([d.role, d.headcount, berlinParts(d.start!).hour, berlinParts(d.end!).hour]).toEqual(['server', 4, 17, 23]);
  });

  it('marks what is missing or hedged instead of guessing', () => {
    const [d] = x.extract('Wir bräuchten vielleicht ca. 10 Kommissionierer am 05.12., Zeit noch unklar', ctx);
    expect(d.confidence).toBeLessThan(0.9);
    expect(d.notes.join(' ')).toMatch(/time missing/);
    expect(d.notes.join(' ')).toMatch(/hedged/);
    const [n] = x.extract('Bitte 5 Kassierer am 06.12. 8-16 Uhr', ctx);
    expect(n.notes).toContain('site missing');
  });

  it('does not read times or dates as headcounts', () => {
    const [d] = x.extract('Halle 3, 05.12., Kommissionierer 6-14 Uhr', ctx);
    expect(d.headcount).toBeNull();
  });

  it('grounding rejects numbers that are not in the text', () => {
    const [d] = x.extract('am 05.12. 12 Kommissionierer in Halle 3 von 6 bis 14 Uhr', ctx);
    expect(grounded(d, 'am 05.12. 12 Kommissionierer in Halle 3 von 6 bis 14 Uhr')).toBe(true);
    expect(grounded({ ...d, headcount: 20 }, 'am 05.12. 12 Kommissionierer in Halle 3 von 6 bis 14 Uhr')).toBe(false);
  });
});
