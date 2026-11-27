/**
 * Runs the simulated months for each design on the same world and scores them against the truth.
 *   node dist/sim/run.js dev       -> reports/dev.json
 *   node dist/sim/run.js heldout   -> once; reports/heldout.lock holds its hash
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Business, loadBusiness, repoRoot } from '../src/config';
import { HOUR, ShiftOrder } from '../src/domain/order';
import { loadRoles, RoleDictionary } from '../src/domain/roles';
import { fromBeeline } from '../src/hub/adapters/beeline';
import { FieldglassDiffer } from '../src/hub/adapters/fieldglass';
import { SftpCsvImporter } from '../src/hub/adapters/sftp-csv';
import { IntegrationHub } from '../src/hub/hub';
import { IntakeAgent } from '../src/intake/agent';
import { RuleExtractor } from '../src/intake/extract';
import { OrderService } from '../src/orders/service';
import { MemoryOrderStore } from '../src/orders/store';
import { reconcile } from '../src/timesheets/reconcile';
import { NaiveDesign } from './naive';
import { Delivery, World, WorldCfg, loadWorldCfg } from './world';

interface Active {
  headcount: number;
  start: number;
  end: number;
  rateCents: number;
}

class Clock {
  t = 0;
  now = () => this.t;
}

export class HubDesign {
  name = 'hub';
  store = new MemoryOrderStore();
  orders: OrderService;
  hub: IntegrationHub;
  intake: IntakeAgent;
  fg = new Map<string, FieldglassDiffer>();
  csv = new Map<string, SftpCsvImporter>();
  byTrue = new Map<string, string[]>();
  opsMinutes = 0;
  emailsAuto = 0;
  emailsReview = 0;
  emailsWrongAuto = 0;
  pendingRelease: Array<{ at: number; id: string }> = [];

  constructor(
    private w: World,
    private roles: RoleDictionary,
    private b: Business,
    private clock: Clock,
    private intakeOn = true,
  ) {
    this.orders = new OrderService(this.store, b, clock.now);
    this.hub = new IntegrationHub(this.store, this.orders);
    this.intake = new IntakeAgent(new RuleExtractor(roles), this.orders, b);
  }

  private track(trueId: string, id: string) {
    this.byTrue.set(trueId, [...(this.byTrue.get(trueId) ?? []), id]);
  }

  async deliver(d: Delivery): Promise<void> {
    const now = this.clock.t;
    const rejectedBefore = this.hub.rejected.length;
    if (d.kind === 'beeline') await this.hub.receive([fromBeeline(d.customer.id, d.payload, this.roles, now)]);
    else if (d.kind === 'fieldglass') {
      if (!this.fg.has(d.customer.id)) this.fg.set(d.customer.id, new FieldglassDiffer(d.customer.id, this.roles));
      await this.hub.receive(this.fg.get(d.customer.id)!.ingest(d.seq, d.csv, now));
    } else if (d.kind === 'sftp') {
      if (!this.csv.has(d.customer.id)) this.csv.set(d.customer.id, new SftpCsvImporter(d.customer.id, this.roles));
      await this.hub.receive(this.csv.get(d.customer.id)!.ingest(d.seq, d.csv, now));
    } else if (d.kind === 'portal') {
      const id = this.byTrue.get(d.trueId)?.[0];
      if (d.op === 'place') {
        const { order } = await this.orders.place({ ...d.spec!, customerId: d.customer.id, source: 'portal' });
        this.track(d.trueId, order.id);
      } else if (id && d.op === 'cancel') await this.orders.cancel(id, 'portal');
      else if (id) await this.orders.amend(id, { headcount: d.spec!.headcount, start: d.spec!.start, end: d.spec!.end }, 'portal');
    } else {
      await this.email(d);
    }
    // holds go to an account manager, who confirms the rate card with the customer within the hour
    for (const o of await this.store.list({ status: 'ON_HOLD' })) {
      if (!this.pendingRelease.some((p) => p.id === o.id)) {
        this.pendingRelease.push({ at: now + HOUR, id: o.id });
        this.opsMinutes += this.b.ops.minutesPerCorrection;
      }
    }
    this.opsMinutes += (this.hub.rejected.length - rejectedBefore) * this.b.ops.minutesPerCorrection;
  }

  private async email(d: Extract<Delivery, { kind: 'email' }>) {
    const truth = this.w.byId.get(d.trueId)!.versions[0].spec;
    const manual = async () => {
      const { order } = await this.orders.place({ ...truth, customerId: d.customer.id, source: 'email', externalRef: d.messageId });
      this.track(d.trueId, order.id);
    };
    if (!this.intakeOn) {
      this.opsMinutes += this.b.intake.manualEntryMinutes;
      return manual();
    }
    const decisions = await this.intake.handle(d.customer.id, d.messageId, d.text, { receivedAt: this.clock.t, sites: d.customer.sites });
    const auto = decisions.filter((x) => x.action === 'auto');
    if (decisions.length === 1 && auto.length === 1) {
      this.emailsAuto++;
      this.track(d.trueId, auto[0].orderId!);
      const o = (await this.store.get(auto[0].orderId!))!;
      if (
        o.site !== truth.site ||
        o.role !== truth.role ||
        o.headcount !== truth.headcount ||
        o.start !== truth.start ||
        o.end !== truth.end
      ) {
        this.emailsWrongAuto++;
      }
      return;
    }
    for (const a of auto) await this.orders.cancel(a.orderId!, 'intake-review'); // a person handles the whole email
    this.emailsReview++;
    this.opsMinutes += this.b.intake.reviewMinutes;
    await manual();
  }

  async tick(now: number) {
    const due = this.pendingRelease.filter((p) => p.at <= now);
    this.pendingRelease = this.pendingRelease.filter((p) => p.at > now);
    for (const p of due) await this.orders.release(p.id);
  }

  private async ordersFor(trueId: string): Promise<ShiftOrder[]> {
    const o = this.w.byId.get(trueId)!;
    const src = { beeline: 'vms:beeline', fieldglass: 'vms:fieldglass', sftp: 'sftp:csv' }[o.customer.channel as 'beeline'];
    if (src) {
      const x = await this.store.byExternal(src, trueId);
      return x ? [x] : [];
    }
    return (await Promise.all((this.byTrue.get(trueId) ?? []).map((id) => this.store.get(id)))).filter((x): x is ShiftOrder => !!x);
  }

  async active(trueId: string): Promise<Active[]> {
    return (await this.ordersFor(trueId)).filter((o) => o.status === 'OPEN');
  }

  async feesBilled(trueId: string): Promise<number> {
    return (await this.ordersFor(trueId)).reduce((s, o) => s + o.lateCancelFeeCents, 0);
  }
}

type Design = HubDesign | NaiveDesign;

export async function runDesign(seed: number, name: string, cfg: WorldCfg): Promise<Record<string, number | string | boolean>> {
  const b = loadBusiness();
  const roles = loadRoles();
  const w = new World(seed, cfg, b.rateCards);
  const clock = new Clock();
  const design: Design =
    name === 'naive'
      ? new NaiveDesign(w, roles, b.intake.manualEntryMinutes)
      : new HubDesign(w, roles, b, clock, name !== 'hub_manual_intake');
  const deliveries = w.deliveries();
  const checks = w.orders.map((o) => ({ at: w.dispatchAt(o), o })).sort((a, b) => a.at - b.at);
  let di = 0;
  let ci = 0;
  const m = {
    workers_to_cancelled: 0,
    shifts_staffed_when_cancelled: 0,
    missed_orders: 0,
    missed_workers: 0,
    duplicate_orders: 0,
    extra_workers: 0,
    wrong_headcount: 0,
    wrong_time: 0,
    correct_shifts: 0,
    active_shifts: 0,
    fees_owed_eur: 0,
    fees_billed_eur: 0,
    fees_unbilled_eur: 0,
    fees_overbilled_eur: 0,
    underbilled_eur: 0,
    invoice_disputes: 0,
    timesheet_holds: 0,
  };
  let nextTick = 0;
  const known = new Map<string, number>(); // latest order version any delivery so far has carried
  let avoidable = 0;
  let avoidableToCancelled = 0;
  while (di < deliveries.length || ci < checks.length) {
    const nd = deliveries[di]?.at ?? Infinity;
    const nc = checks[ci]?.at ?? Infinity;
    const t = Math.min(nd, nc);
    clock.t = t;
    while (nextTick <= t) {
      await design.tick(nextTick);
      nextTick += 15 * 60000;
    }
    if (nd <= nc) {
      const dv = deliveries[di++];
      for (const [id, v] of dv.reflects) known.set(id, Math.max(known.get(id) ?? -1, v));
      await design.deliver(dv);
      continue;
    }
    const { o } = checks[ci++];
    const truth = w.stateAt(o, t);
    const act = await design.active(o.id);
    // errors a design could have avoided with what had been delivered by now
    const k = known.get(o.id);
    const kv = k === undefined ? null : o.versions[k];
    if (kv?.cancelled && act.length) {
      avoidable++;
      avoidableToCancelled += act.reduce((s, a) => s + a.headcount, 0);
    } else if (
      kv &&
      !kv.cancelled &&
      (act.length !== 1 || act[0].headcount !== kv.spec.headcount || act[0].start !== kv.spec.start || act[0].end !== kv.spec.end)
    ) {
      avoidable++;
    }
    const owed = w.feesOwed(o, b.cutoffHours, b.lateCancelBillableHours);
    const billed = await design.feesBilled(o.id);
    m.fees_owed_eur += owed / 100;
    m.fees_billed_eur += billed / 100;
    m.fees_unbilled_eur += Math.max(0, owed - billed) / 100;
    m.fees_overbilled_eur += Math.max(0, billed - owed) / 100;
    if (truth.cancelled) {
      if (act.length) {
        m.shifts_staffed_when_cancelled++;
        m.workers_to_cancelled += act.reduce((s, a) => s + a.headcount, 0);
      }
      continue;
    }
    m.active_shifts++;
    if (!act.length) {
      m.missed_orders++;
      m.missed_workers += truth.spec.headcount;
      continue;
    }
    if (act.length > 1) {
      m.duplicate_orders += act.length - 1;
      m.extra_workers += act.slice(1).reduce((s, a) => s + a.headcount, 0);
    }
    const a = act[0];
    const hcOk = a.headcount === truth.spec.headcount;
    const tOk = a.start === truth.spec.start && a.end === truth.spec.end;
    if (!hcOk) m.wrong_headcount++;
    if (!tOk) m.wrong_time++;
    if (hcOk && tOk && act.length === 1) m.correct_shifts++;
    const hours = (truth.spec.end - truth.spec.start) / HOUR;
    m.underbilled_eur += (Math.max(0, w.rateCards[truth.spec.role] - a.rateCents) * hours * truth.spec.headcount) / 100;
    if (o.disagreeHours) {
      if (design instanceof HubDesign) {
        const check = reconcile(
          { ...(a as ShiftOrder), id: o.id, lateCancelFeeCents: 0 } as ShiftOrder,
          [{ workerId: 'w1', ourMinutes: hours * 60, customerApprovedMinutes: hours * 60 - 30 }],
          b,
        );
        if (check.held.length) {
          m.timesheet_holds++;
          design.opsMinutes += b.ops.timesheetResolutionMinutes;
        }
      } else {
        m.invoice_disputes++;
        design.opsMinutes += b.ops.minutesPerDispute;
      }
    }
  }
  const wrong = m.missed_orders + m.duplicate_orders + m.wrong_headcount + m.wrong_time + m.shifts_staffed_when_cancelled;
  design.opsMinutes += wrong * b.ops.minutesPerCorrection;
  const out: Record<string, number | string | boolean> = { design: name, seed, orders: w.orders.length };
  for (const [k, v] of Object.entries(m)) out[k] = Math.round(v * 100) / 100;
  out.avoidable_errors = avoidable;
  out.workers_to_cancelled_avoidable = avoidableToCancelled;
  out.correct_share = Math.round((m.correct_shifts / Math.max(1, m.active_shifts)) * 10000) / 10000;
  out.ops_hours = Math.round((design.opsMinutes / 60) * 10) / 10;
  if (design instanceof HubDesign) {
    out.emails_auto = design.emailsAuto;
    out.emails_review = design.emailsReview;
    out.emails_wrong_auto = design.emailsWrongAuto;
    out.hub_stale_ignored = design.hub.counts.stale;
    out.hub_held = design.hub.counts.held;
    out.rejected = design.hub.rejected.length;
  } else {
    out.emails_auto = 0;
    out.emails_review = design.emailsManual;
    out.emails_wrong_auto = 0;
    out.email_typos = design.emailTypos;
  }
  return out;
}

export const DESIGNS = ['naive', 'hub', 'hub_manual_intake'];

async function main() {
  const arg = process.argv[2] ?? 'dev';
  const verify = arg === 'verify-heldout'; // CI: re-run the held-out seeds and check they reproduce the locked file
  const which = (verify ? 'heldout' : arg) as 'dev' | 'heldout';
  const reports = join(repoRoot(), 'reports');
  const lock = join(reports, 'heldout.lock');
  if (which === 'heldout' && !verify && existsSync(lock))
    throw new Error('held-out seeds already ran; results are locked in reports/heldout.lock');
  const cfg = loadWorldCfg();
  const rows = [];
  for (const seed of cfg.seeds[which]) {
    const t0 = Date.now();
    for (const d of DESIGNS) rows.push(await runDesign(seed, d, cfg));
    console.error(`seed ${seed}: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  const text = JSON.stringify(rows, null, 2) + '\n';
  if (verify) {
    const hash = createHash('sha256').update(text).digest('hex');
    if (hash !== readFileSync(lock, 'utf8').trim()) throw new Error('held-out run does not reproduce reports/heldout.lock');
    console.error('held-out run reproduces the lock');
    return;
  }
  mkdirSync(reports, { recursive: true });
  const file = join(reports, `${which}.json`);
  writeFileSync(file, text);
  if (which === 'heldout') writeFileSync(lock, createHash('sha256').update(readFileSync(file)).digest('hex') + '\n');
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
