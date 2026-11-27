const TZ = 'Europe/Berlin';
const day = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short' });
const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const key = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** YYYY-MM-DD of the Berlin calendar day an instant falls on. */
export const berlinDay = (ms: number) => key.format(ms);
export const dayLabel = (ms: number) => day.format(ms);
export const clock = (ms: number) => time.format(ms);
export const span = (start: number, end: number) => `${clock(start)}–${clock(end)}`;

export function hoursUntil(ms: number, now: number) {
  return (ms - now) / 3_600_000;
}
