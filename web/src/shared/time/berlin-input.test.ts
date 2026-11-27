import { describe, expect, it } from 'vitest';
import { berlinToMs, msToBerlinInputs } from './berlin-input';

describe('Berlin form times', () => {
  it('converts winter and summer wall-clock times', () => {
    expect(new Date(berlinToMs('2026-12-07', '06:00')!).toISOString()).toBe('2026-12-07T05:00:00.000Z');
    expect(new Date(berlinToMs('2026-07-01', '06:00')!).toISOString()).toBe('2026-07-01T04:00:00.000Z');
    expect(berlinToMs('', '06:00')).toBeNull();
  });
  it('round-trips', () => {
    const ms = Date.UTC(2026, 11, 7, 21, 15);
    expect(msToBerlinInputs(ms)).toEqual({ date: '2026-12-07', time: '22:15' });
    expect(berlinToMs('2026-12-07', '22:15')).toBe(ms);
  });
});
