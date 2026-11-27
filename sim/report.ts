/** Gate, evaluation report, README results block and dashboard, from reports/*.json. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/config';

type Row = Record<string, number | string | boolean>;
type Pooled = Record<string, Record<string, number | number[]>>;

const ROOT = repoRoot();
const REPORTS = join(ROOT, 'reports');
const DESIGNS = ['naive', 'hub', 'hub_manual_intake'];
const LABEL: Record<string, string> = { naive: 'Naive importers', hub: 'Hub', hub_manual_intake: 'Hub, emails typed by hand' };
const COLOR: Record<string, string> = { naive: 'var(--c1)', hub: 'var(--c2)', hub_manual_intake: 'var(--c3)' };
const SUM = [
  'orders',
  'workers_to_cancelled',
  'shifts_staffed_when_cancelled',
  'missed_orders',
  'missed_workers',
  'duplicate_orders',
  'extra_workers',
  'wrong_headcount',
  'wrong_time',
  'correct_shifts',
  'active_shifts',
  'fees_owed_eur',
  'fees_billed_eur',
  'fees_unbilled_eur',
  'fees_overbilled_eur',
  'underbilled_eur',
  'invoice_disputes',
  'timesheet_holds',
  'ops_hours',
  'emails_auto',
  'emails_review',
  'emails_wrong_auto',
  'avoidable_errors',
  'workers_to_cancelled_avoidable',
];
const ROWS: Array<[string, string]> = [
  ['workers_to_cancelled', 'Workers sent to cancelled shifts'],
  ['workers_to_cancelled_avoidable', '... of which the cancellation had already arrived'],
  ['extra_workers', 'Extra workers from duplicate orders'],
  ['missed_workers', 'Workers missing from shifts the customer wanted'],
  ['correct_share_pct', 'Shifts staffed exactly as ordered (%)'],
  ['avoidable_errors', 'Staffing errors with the change already delivered'],
  ['fees_unbilled_eur', 'Cut-off fees not billed (EUR)'],
  ['underbilled_eur', 'Billed below the rate card (EUR)'],
  ['invoice_disputes', 'Invoices disputed over hours'],
  ['emails_auto_pct', 'Order emails turned into orders without a person (%)'],
  ['ops_hours', 'Account-manager hours on fixes, disputes and intake'],
];

function pooled(rows: Row[]): Pooled {
  const out: Pooled = {};
  for (const d of DESIGNS) {
    const rs = rows.filter((r) => r.design === d);
    if (!rs.length) continue;
    const p: Record<string, number | number[]> = {};
    for (const k of SUM) p[k] = Math.round(rs.reduce((s, r) => s + Number(r[k] ?? 0), 0) * 100) / 100;
    p.seeds = rs.map((r) => Number(r.seed));
    p.correct_share = Math.round(((p.correct_shifts as number) / (p.active_shifts as number)) * 10000) / 10000;
    p.correct_share_pct = Math.round((p.correct_share as number) * 1000) / 10;
    const emails = (p.emails_auto as number) + (p.emails_review as number);
    p.emails_auto_pct = emails ? Math.round(((p.emails_auto as number) / emails) * 1000) / 10 : 0;
    p.fee_error_share =
      Math.round((((p.fees_unbilled_eur as number) + (p.fees_overbilled_eur as number)) / (p.fees_owed_eur as number)) * 1000) / 1000;
    out[d] = p;
  }
  if (out.naive && out.hub)
    out.hub.ops_hours_vs_naive = Math.round(((out.hub.ops_hours as number) / (out.naive.ops_hours as number)) * 1000) / 1000;
  return out;
}

function gate(p: Pooled) {
  const rules = JSON.parse(readFileSync(join(ROOT, 'config', 'gate.json'), 'utf8')) as Record<
    string,
    Record<string, { max?: number; min?: number }>
  >;
  const checks = [];
  for (const [design, metrics] of Object.entries(rules)) {
    if (design.startsWith('_')) continue;
    for (const [metric, rule] of Object.entries(metrics)) {
      const v = p[design][metric] as number;
      const ok = v !== undefined && (rule.max === undefined || v <= rule.max) && (rule.min === undefined || v >= rule.min);
      checks.push({ design, metric, value: v, rule, ok });
    }
  }
  return checks;
}

const fmt = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 1 }) : String(v));

function table(p: Pooled): string {
  const ds = DESIGNS.filter((d) => p[d]);
  const lines = [`| | ${ds.map((d) => LABEL[d]).join(' | ')} |`, `|---|${ds.map(() => '--:').join('|')}|`];
  for (const [k, name] of ROWS) lines.push(`| ${name} | ${ds.map((d) => fmt(p[d][k])).join(' | ')} |`);
  return lines.join('\n');
}

function gateMd(checks: ReturnType<typeof gate>): string {
  return [
    '| Check | Rule | Value | |',
    '|---|---|--:|---|',
    ...checks.map(
      (c) =>
        `| ${c.metric} | ${Object.entries(c.rule)
          .map(([k, v]) => `${k} ${v}`)
          .join(' and ')} | ${c.value} | ${c.ok ? 'pass' : '**FAIL**'} |`,
    ),
  ].join('\n');
}

function lockOk(): boolean {
  const lock = join(REPORTS, 'heldout.lock');
  const f = join(REPORTS, 'heldout.json');
  return (
    existsSync(lock) && existsSync(f) && readFileSync(lock, 'utf8').trim() === createHash('sha256').update(readFileSync(f)).digest('hex')
  );
}

function bars(p: Pooled, key: string): string {
  const ds = DESIGNS.filter((d) => p[d]);
  const vals = ds.map((d) => Number(p[d][key] ?? 0));
  const top = Math.max(...vals) || 1;
  const w = 560;
  const bh = 13;
  const gap = 4;
  let svg = `<svg viewBox="0 0 ${w + 90} ${ds.length * (bh + gap)}" role="img" aria-label="${key}">`;
  ds.forEach((d, i) => {
    const y = i * (bh + gap);
    const bw = vals[i] ? Math.max(2, (w * vals[i]) / top) : 0;
    if (bw)
      svg += `<rect rx="3" x="0" y="${y}" width="${bw.toFixed(1)}" height="${bh}" fill="${COLOR[d]}" data-tip="${LABEL[d]}: ${fmt(vals[i])}"/>`;
    svg += `<text class="v" x="${(bw + 6).toFixed(1)}" y="${y + bh - 2}">${fmt(vals[i])}</text>`;
  });
  return svg + '</svg>';
}

const CSS = `:root{--bg:#f4f3ef;--card:#fff;--ink:#17191c;--ink2:#565b63;--ink3:#8b9099;--rule:#e2e0da;--c1:#c8442f;--c2:#1668a8;--c3:#b7861f;--ok:#2f7a4f;--bad:#b3261e;
--display:"Fraunces","Iowan Old Style",Georgia,serif;--sans:"Inter",ui-sans-serif,system-ui,sans-serif;--mono:"JetBrains Mono",ui-monospace,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#121315;--card:#1a1b1e;--ink:#ecebe7;--ink2:#a9adb5;--ink3:#7c8089;--rule:#2b2d31;--c1:#e0705a;--c2:#5ea3d6;--c3:#b8862a;--ok:#5fbf86;--bad:#ef6f66}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 var(--sans)}main{max-width:1140px;margin:0 auto;padding:36px 28px 56px}
.k{font:500 11px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--ink3)}h1{font:600 34px/1.12 var(--display);margin:8px 0 0;max-width:26ch}
.sub{color:var(--ink2);max-width:80ch;margin:12px 0 24px}.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:16px}
.tile{background:var(--card);border:1px solid var(--rule);border-radius:10px;padding:14px 16px;border-top:3px solid var(--c2)}
.tile b{display:block;font:600 28px/1.1 var(--display)}.tile span{color:var(--ink2);font-size:12px}.tile small{display:block;color:var(--ink3);font:11px var(--mono);margin-top:8px}
.card{background:var(--card);border:1px solid var(--rule);border-radius:10px;padding:18px 20px;margin-bottom:16px}.card h2{font:600 18px var(--display);margin:0 0 2px}
.card p{color:var(--ink2);font-size:13px;margin:0 0 12px}.legend{display:flex;gap:18px;font-size:12px;color:var(--ink2);margin:0 0 12px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
.rows{display:grid;grid-template-columns:300px 1fr;row-gap:12px;column-gap:16px;align-items:center}.rows svg{width:100%;height:auto;overflow:visible}
.v{fill:var(--ink);font:600 11px var(--mono)}.split{display:grid;grid-template-columns:1fr 1fr;gap:16px}
table{width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums}th,td{padding:6px;border-bottom:1px solid var(--rule);text-align:right}
th:first-child,td:first-child{text-align:left}th{color:var(--ink3);font:500 11px var(--mono)}.ok{color:var(--ok);font-weight:600}.bad{color:var(--bad);font-weight:600}
.tip{position:fixed;pointer-events:none;background:var(--ink);color:var(--bg);font:12px var(--mono);padding:6px 8px;border-radius:6px;opacity:0;transition:opacity .12s}.tip.on{opacity:1}
footer{color:var(--ink3);font-size:12px}@media (max-width:880px){.tiles{grid-template-columns:repeat(2,1fr)}.split,.rows{grid-template-columns:1fr}}`;

function dashboard(
  dev: Pooled,
  held: Pooled | null,
  checks: ReturnType<typeof gate>,
  devRows: Row[],
  gates: { dev: boolean; heldout: boolean },
): string {
  const src = held ?? dev;
  const n = src.naive;
  const h = src.hub;
  const tiles: Array<[string, string, string]> = [
    [fmt(h.workers_to_cancelled), 'workers sent to cancelled shifts', `naive: ${fmt(n.workers_to_cancelled)}`],
    [fmt(h.extra_workers), 'extra workers from duplicate orders', `naive: ${fmt(n.extra_workers)}`],
    [`€${fmt(h.underbilled_eur)}`, 'billed below the rate card', `naive: €${fmt(n.underbilled_eur)}`],
    [`${fmt(h.ops_hours)} h`, 'account-manager hours', `naive: ${fmt(n.ops_hours)} h`],
  ];
  const which = held
    ? `held-out seeds ${(held.hub.seeds as number[]).join(', ')} (run once, locked)`
    : `dev seeds ${(dev.hub.seeds as number[]).join(', ')}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>staffing-demand-hub: simulated months</title><style>${CSS}</style></head><body><main>
<div class="k">staffing-demand-hub · simulated months of B2B demand</div>
<h1>Orders from portals, VMSs, files and emails, staffed as the customer meant them</h1>
<p class="sub">60 business customers over eight weeks: Beeline-style notifications that arrive late, twice and out of order, Fieldglass-style
snapshots with missing rows, German SFTP files re-sent on every change, portal orders and free-text emails. Amendments, cancellations inside the
cut-off, stale rates in customers' systems and timesheets that disagree. Showing ${which}.</p>
<section class="tiles">${tiles.map(([a, b, c]) => `<div class="tile"><b>${a}</b><span>${b}</span><small>${c}</small></div>`).join('')}</section>
<section class="card"><h2>Outcomes, pooled over the seeds</h2><p>Each row has its own scale.</p>
<div class="legend">${DESIGNS.filter((d) => src[d])
    .map((d) => `<span><i style="background:${COLOR[d]}"></i>${LABEL[d]}</span>`)
    .join('')}</div>
<div class="rows">${ROWS.map(([k, name]) => `<div>${name}</div>${bars(src, k)}`).join('')}</div></section>
<div class="split"><section class="card"><h2>Release gate</h2><p>config/gate.json · dev ${gates.dev ? 'pass' : 'FAIL'}${held ? ` · held-out ${gates.heldout ? 'pass' : 'FAIL'}` : ''}</p>
<table><tr><th>check</th><th>rule</th><th>value</th><th></th></tr>${checks
    .map(
      (c) =>
        `<tr><td>${c.metric}</td><td>${Object.entries(c.rule)
          .map(([k, v]) => `${k} ${v}`)
          .join(' and ')}</td><td>${c.value}</td><td class="${c.ok ? 'ok' : 'bad'}">${c.ok ? 'pass' : 'FAIL'}</td></tr>`,
    )
    .join('')}</table></section>
<section class="card"><h2>Per seed (dev)</h2><p>Same customers and faults per seed.</p><table><tr><th>seed</th><th style="text-align:left">design</th><th>to cancelled</th><th>extra</th><th>correct %</th><th>ops h</th></tr>
${devRows.map((r) => `<tr><td>${r.seed}</td><td style="text-align:left">${LABEL[r.design as string]}</td><td>${r.workers_to_cancelled}</td><td>${r.extra_workers}</td><td>${(Number(r.correct_share) * 100).toFixed(1)}</td><td>${r.ops_hours}</td></tr>`).join('')}</table></section></div>
<footer>Generated by <code>npm run report</code> from reports/*.json. Simulated customers and systems; see the README for what is and is not simulated.</footer>
</main><div class="tip" id="tip"></div><script>const tip=document.getElementById('tip');document.querySelectorAll('[data-tip]').forEach(el=>{el.addEventListener('mousemove',e=>{tip.textContent=el.dataset.tip;tip.style.left=(e.clientX+12)+'px';tip.style.top=(e.clientY-28)+'px';tip.classList.add('on')});el.addEventListener('mouseleave',()=>tip.classList.remove('on'))});</script>
</body></html>
`;
}

function main() {
  const load = (w: string) =>
    existsSync(join(REPORTS, `${w}.json`)) ? (JSON.parse(readFileSync(join(REPORTS, `${w}.json`), 'utf8')) as Row[]) : null;
  const devRows = load('dev');
  if (!devRows) throw new Error('run `npm run sim -- dev` first');
  const heldRows = load('heldout');
  const dev = pooled(devRows);
  const held = heldRows ? pooled(heldRows) : null;
  const dc = gate(dev);
  const hc = held ? gate(held) : [];
  const gates = { dev: dc.every((c) => c.ok), heldout: hc.length > 0 && hc.every((c) => c.ok) };
  writeFileSync(
    join(REPORTS, 'summary.json'),
    JSON.stringify({ dev, heldout: held, gate: { devChecks: dc, heldoutChecks: hc, ...gates }, heldoutLockVerified: lockOk() }, null, 2) +
      '\n',
  );
  const ev = [
    '# Evaluation',
    '',
    'Generated by `npm run report`. Do not edit by hand.',
    '',
    '## Dev seeds',
    '',
    table(dev),
    '',
    gateMd(dc),
  ];
  if (held) ev.push('', '## Held-out seeds (run once)', '', table(held), '', gateMd(hc));
  writeFileSync(join(REPORTS, 'EVALUATION.md'), ev.join('\n') + '\n');
  writeFileSync(join(REPORTS, 'dashboard.html'), dashboard(dev, held, hc.length ? hc : dc, devRows, gates));
  const readme = join(ROOT, 'README.md');
  if (existsSync(readme)) {
    const text = readFileSync(readme, 'utf8');
    const a = '<!-- results:start -->';
    const b = '<!-- results:end -->';
    if (text.includes(a) && text.includes(b)) {
      const block = [
        `Simulated eight-week periods with about ${fmt(Math.round((dev.hub.orders as number) / (dev.hub.seeds as number[]).length))} orders each from 60 business customers; every design meets the same customers, changes and faults.`,
        '',
        `**Dev seeds ${(dev.hub.seeds as number[]).join(', ')}** (gate: ${gates.dev ? 'pass' : 'FAIL'})`,
        '',
        table(dev),
      ];
      if (held)
        block.push(
          '',
          `**Held-out seeds ${(held.hub.seeds as number[]).join(', ')}, run once** (gate: ${gates.heldout ? 'pass' : 'FAIL'}; lock ${lockOk() ? 'verified' : 'MISSING'})`,
          '',
          table(held),
        );
      block.push('', 'Generated by `npm run report` from `reports/*.json`; the dashboard is `reports/dashboard.html`.');
      writeFileSync(readme, text.split(a)[0] + a + '\n' + block.join('\n') + '\n' + b + text.split(b)[1]);
    }
  }
  console.log(JSON.stringify({ gates, heldoutLockVerified: lockOk() }));
  if (!gates.dev || (held && !gates.heldout)) process.exit(1);
}

main();
