/* global process, fetch, console */
// Fills a running API (default http://localhost:3000) with a few days of realistic demo traffic,
// so the portal has something to show. Usage: node scripts/seed-demo.mjs [baseUrl]
const BASE = process.argv[2] ?? 'http://localhost:3000';
const H = 3_600_000;

async function post(path, body, headers = {}) {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  if (!r.ok && r.status !== 422) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

// Berlin wall clock -> instant (winter offset is enough for a demo in Dec–Feb; summer handled by Intl below)
function berlin(daysAhead, hour, minute = 0) {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
  const [y, m, d] = fmt
    .format(new Date(now.getTime() + daysAhead * 24 * H))
    .split('-')
    .map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, minute);
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Berlin',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(guess);
  const g = (k) => Number(p.find((x) => x.type === k).value);
  return guess - (Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - guess);
}
const iso = (ms) => new Date(ms).toISOString();
const de = (ms) => {
  const p = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(ms);
  const g = (k) => p.find((x) => x.type === k).value;
  return { date: `${g('day')}.${g('month')}.${g('year')}`, time: `${g('hour')}:${g('minute')}`, short: `${g('day')}.${g('month')}.` };
};

const req = (id, rev, day, h, len, positions, title, extra = {}) => ({
  requisitionId: id,
  revision: rev,
  status: 'OPEN',
  site: 'Kaufland DC Lübbenau',
  jobTitle: title,
  startUtc: iso(berlin(day, h)),
  endUtc: iso(berlin(day, h + len)),
  positions,
  billRate: 24.5,
  ...extra,
});

// Beeline: revisions out of order, a duplicate, a stale rate, a cancellation, an unknown title
const beeline = [
  req('KL-4471', 1, 1, 6, 8, 14, 'Kommissionierer'),
  req('KL-4471', 3, 1, 6, 8, 18, 'Kommissionierer'),
  req('KL-4471', 2, 1, 6, 8, 16, 'Kommissionierer'),
  req('KL-4472', 1, 1, 14, 8, 6, 'Staplerfahrer', { billRate: 28.9 }),
  req('KL-4472', 1, 1, 14, 8, 6, 'Staplerfahrer', { billRate: 28.9 }),
  req('KL-4475', 1, 2, 22, 8, 9, 'Lagerhelfer', { billRate: 22.5 }),
  req('KL-4480', 1, 3, 6, 8, 12, 'Kommissionierer'),
  req('KL-4480', 2, 3, 6, 8, 12, 'Kommissionierer', { status: 'CANCELLED', updatedAt: iso(Date.now() - 2 * H) }),
  req('KL-4483', 1, 4, 6, 6, 3, 'Schichtleiter'),
];
for (const r of beeline) await post('/v1/integrations/beeline/kaufland-logistik', r);

// Fieldglass: two snapshots; one posting changes, one drops out (not a cancellation), one is cancelled
const fgRow = (id, status, day, h, positions, title = 'Staplerfahrer', rate = '28.90') =>
  [id, status, 'DHL Hub Großbeeren', title, iso(berlin(day, h)), iso(berlin(day, h + 8)), positions, rate].join(',');
const FG = 'Job Posting ID,Status,Site,Job Title,Start,End,Positions,Bill Rate';
await post(
  '/v1/integrations/fieldglass/dhl-supply',
  {
    csv: [
      FG,
      fgRow('JP-2201', 'Open', 1, 22, 5),
      fgRow('JP-2202', 'Open', 2, 6, 8, 'Lagerhelfer', '23.90'),
      fgRow('JP-2203', 'Open', 3, 14, 4),
    ].join('\n'),
  },
  { 'x-snapshot-seq': '1' },
);
await post(
  '/v1/integrations/fieldglass/dhl-supply',
  { csv: [FG, fgRow('JP-2201', 'Open', 1, 22, 7), fgRow('JP-2203', 'Cancelled', 3, 14, 4)].join('\n') },
  { 'x-snapshot-seq': '2' },
);

// SFTP: a German order file, re-sent with one line cancelled
const SF = '﻿Auftragsnummer;Standort;Tätigkeit;Datum;Von;Bis;Anzahl;Stundensatz;Status';
const sfRow = (id, day, from, to, n, title, rate, status = 'aktiv') => {
  const s = de(berlin(day, from));
  return [
    id,
    'REWE Lager Oranienburg',
    title,
    s.date,
    `${String(from).padStart(2, '0')}:00`,
    `${String(to).padStart(2, '0')}:00`,
    n,
    rate,
    status,
  ].join(';');
};
const file1 = [
  SF,
  sfRow('R-90311', 2, 6, 14, 10, 'Kommissionierer', '24,50'),
  sfRow('R-90312', 2, 14, 22, 8, 'Kommissionierer', '24,50'),
  sfRow('R-90313', 4, 22, 6, 4, 'Verräumer', '23,20'),
].join('\r\n');
const file2 = [
  SF,
  sfRow('R-90311', 2, 6, 14, 10, 'Kommissionierer', '24,50'),
  sfRow('R-90312', 2, 14, 22, 8, 'Kommissionierer', '24,50', 'storniert'),
  sfRow('R-90313', 4, 22, 6, 4, 'Verräumer', '23,20'),
  sfRow('R-90314', 5, 6, 14, 3, 'Regalpfleger', '23,20'),
].join('\r\n');
await post('/v1/integrations/sftp/rewe-dc-nord', { csv: file1 }, { 'x-file-seq': '1' });
await post('/v1/integrations/sftp/rewe-dc-nord', { csv: file2 }, { 'x-file-seq': '2' });

// Portal orders
for (const [day, h, len, n, role, site] of [
  [1, 17, 6, 12, 'server', 'Messe Berlin, Halle 20'],
  [3, 10, 8, 4, 'cashier', 'Galeria Alexanderplatz'],
  [5, 11, 6, 20, 'event', 'Uber Arena'],
]) {
  await post('/v1/orders', {
    customerId: 'portal-direct',
    site,
    role,
    headcount: n,
    start: iso(berlin(day, h)),
    end: iso(berlin(day, h + len)),
  });
}

// Emails: clear ones become orders on their own, vague ones wait for a person
const d2 = de(berlin(2, 6)).short,
  d3 = de(berlin(3, 6)).short,
  d4 = de(berlin(4, 6)).short;
const emails = [
  ['m-101', 'Hallo, wir brauchen am ' + d2 + ' 6 Küchenhilfen in der Kantine Adlershof von 10 bis 15 Uhr. Danke!', ['Kantine Adlershof']],
  ['m-102', 'Could you send 4 servers to Hotel Zoo on ' + d3 + ', 5pm to 11pm? Thanks, Jana', ['Hotel Zoo']],
  [
    'm-103',
    'Hallo zusammen,\nwir benötigen am ' + d4 + ' 8 Kommissionierer in Halle 3 von 6 bis 14 Uhr.\nViele Grüße',
    ['Halle 3', 'Lager Nord'],
  ],
  ['m-104', 'Hallo, wir bräuchten vielleicht 5 Kommissionierer in Halle 3 am ' + d3 + ', Zeit folgt noch.', ['Halle 3', 'Lager Nord']],
  [
    'm-105',
    'Hi, könnt ihr ca. 10 Servicekräfte am ' + d4 + ' von 18 bis 23 Uhr schicken? Halle 3 oder Lager Nord, je nachdem.',
    ['Halle 3', 'Lager Nord'],
  ],
  ['m-106', 'Guten Tag, für Samstag bitte Leute für den Einlass, so wie letztes Mal. Danke!', ['Uber Arena']],
];
for (const [id, text, sites] of emails)
  await post('/v1/intake/email', { customerId: id === 'm-102' ? 'hotel-zoo' : 'kaufland-logistik', messageId: id, text, sites });

const h = await (await fetch(BASE + '/v1/integrations/health')).json();
const q = await (await fetch(BASE + '/v1/intake/review')).json();
console.log(JSON.stringify({ hub: h.counts, review: q.length }));
