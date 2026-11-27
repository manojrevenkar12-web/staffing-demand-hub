import { Body, Controller, Get, Header, Headers, HttpCode, HttpException, Inject, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { Pool } from 'pg';
import { collectDefaultMetrics, Counter, Registry } from 'prom-client';
import { z } from 'zod';
import { Business, loadBusiness } from '../config';
import { InvalidOrder } from '../domain/order';
import { loadRoles, RoleDictionary } from '../domain/roles';
import { BeelineRequisition, fromBeeline } from '../hub/adapters/beeline';
import { FieldglassDiffer } from '../hub/adapters/fieldglass';
import { SftpCsvImporter } from '../hub/adapters/sftp-csv';
import { IntegrationHub } from '../hub/hub';
import { IntakeAgent } from '../intake/agent';
import { RuleExtractor } from '../intake/extract';
import { OrderService } from '../orders/service';
import { MemoryOrderStore, OrderStore, PgOrderStore } from '../orders/store';
import { reconcile } from '../timesheets/reconcile';

export const registry = new Registry();
collectDefaultMetrics({ register: registry });
const hubEvents = new Counter({
  name: 'sdh_hub_events_total',
  help: 'integration events by result',
  labelNames: ['source', 'result'],
  registers: [registry],
});

export const TOKENS = {
  store: 'STORE',
  business: 'BUSINESS',
  roles: 'ROLES',
  hub: 'HUB',
  orders: 'ORDERS',
  intake: 'INTAKE',
  adapters: 'ADAPTERS',
};

class Adapters {
  fieldglass = new Map<string, FieldglassDiffer>();
  sftp = new Map<string, SftpCsvImporter>();
  constructor(private roles: RoleDictionary) {}
  fg(c: string) {
    if (!this.fieldglass.has(c)) this.fieldglass.set(c, new FieldglassDiffer(c, this.roles));
    return this.fieldglass.get(c)!;
  }
  csv(c: string) {
    if (!this.sftp.has(c)) this.sftp.set(c, new SftpCsvImporter(c, this.roles));
    return this.sftp.get(c)!;
  }
}

const OrderBody = z.object({
  customerId: z.string().min(1),
  site: z.string().min(1),
  role: z.string().min(1),
  start: z.iso.datetime({ offset: true }),
  end: z.iso.datetime({ offset: true }),
  headcount: z.number().int(),
});
const AmendBody = z.object({
  headcount: z.number().int().optional(),
  start: z.iso.datetime({ offset: true }).optional(),
  end: z.iso.datetime({ offset: true }).optional(),
});
const EmailBody = z.object({ customerId: z.string(), messageId: z.string(), text: z.string().min(1), sites: z.array(z.string()) });
const ConfirmBody = z.object({
  site: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  headcount: z.number().int().optional(),
  start: z.iso.datetime({ offset: true }).optional(),
  end: z.iso.datetime({ offset: true }).optional(),
});
const TimesheetBody = z.object({
  customerRateCents: z.number().int().optional(),
  lines: z.array(z.object({ workerId: z.string(), ourMinutes: z.number().int(), customerApprovedMinutes: z.number().int().nullable() })),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpException({ error: 'invalid request', issues: r.error.issues }, 422);
  return r.data;
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof InvalidOrder) throw new HttpException({ error: e.message }, 422);
    throw e;
  }
}

@Controller()
class HealthController {
  @Get('healthz') health() {
    return { status: 'ok' };
  }
  @Get('metrics') @Header('Content-Type', 'text/plain') async metrics() {
    return registry.metrics();
  }
}

@Controller('v1/orders')
class OrdersController {
  constructor(
    @Inject(TOKENS.orders) private orders: OrderService,
    @Inject(TOKENS.store) private store: OrderStore,
  ) {}

  @Post() async place(@Body() body: unknown) {
    const b = parse(OrderBody, body);
    return guard(
      async () => (await this.orders.place({ ...b, start: Date.parse(b.start), end: Date.parse(b.end), source: 'portal' })).order,
    );
  }
  @Get() async list(@Query('customerId') customerId?: string, @Query('status') status?: string) {
    return (await this.store.list({ customerId, status })).filter((o) => o.headcount > 0);
  }
  @Get(':id') async get(@Param('id') id: string) {
    const o = await this.store.get(id);
    if (!o) throw new HttpException({ error: 'not found' }, 404);
    return o;
  }
  @Patch(':id') async amend(@Param('id') id: string, @Body() body: unknown) {
    const b = parse(AmendBody, body);
    return guard(() =>
      this.orders.amend(
        id,
        { headcount: b.headcount, start: b.start ? Date.parse(b.start) : undefined, end: b.end ? Date.parse(b.end) : undefined },
        'portal',
      ),
    );
  }
  @Post(':id/cancel') @HttpCode(200) async cancel(@Param('id') id: string) {
    return guard(() => this.orders.cancel(id, 'portal'));
  }
  @Post(':id/release') @HttpCode(200) async release(@Param('id') id: string) {
    return guard(() => this.orders.release(id));
  }
}

@Controller('v1/integrations')
class IntegrationsController {
  constructor(
    @Inject(TOKENS.hub) private hub: IntegrationHub,
    @Inject(TOKENS.adapters) private adapters: Adapters,
    @Inject(TOKENS.roles) private roles: RoleDictionary,
  ) {}

  private async run(source: string, items: Parameters<IntegrationHub['receive']>[0]) {
    const results = await this.hub.receive(items);
    for (const r of results) hubEvents.inc({ source, result: r });
    return { results };
  }
  @Post('beeline/:customerId') @HttpCode(200) async beeline(@Param('customerId') c: string, @Body() body: BeelineRequisition) {
    return this.run('vms:beeline', [fromBeeline(c, body, this.roles, Date.now())]);
  }
  @Post('fieldglass/:customerId') @HttpCode(200) async fieldglass(
    @Param('customerId') c: string,
    @Headers('x-snapshot-seq') seq: string,
    @Body() body: { csv: string },
  ) {
    return this.run('vms:fieldglass', this.adapters.fg(c).ingest(Number(seq), body.csv, Date.now()));
  }
  @Post('sftp/:customerId') @HttpCode(200) async sftp(
    @Param('customerId') c: string,
    @Headers('x-file-seq') seq: string,
    @Body() body: { csv: string },
  ) {
    return this.run('sftp:csv', this.adapters.csv(c).ingest(Number(seq), body.csv, Date.now()));
  }
  @Get('health') health() {
    return { counts: this.hub.counts, bySource: this.hub.bySource, rejected: this.hub.rejected.slice(-50) };
  }
}

@Controller('v1/intake')
class IntakeController {
  constructor(@Inject(TOKENS.intake) private intake: IntakeAgent) {}
  @Post('email') async email(@Body() body: unknown) {
    const b = parse(EmailBody, body);
    return this.intake.handle(b.customerId, b.messageId, b.text, { receivedAt: Date.now(), sites: b.sites });
  }
  @Get('review') review(@Query('status') status = 'open') {
    return [...this.intake.queue.values()]
      .filter((i) => status === 'all' || i.status === status)
      .sort((a, b) => a.receivedAt - b.receivedAt);
  }
  @Post('review/:id/confirm') @HttpCode(200) async confirm(@Param('id') id: string, @Body() body: unknown) {
    const c = parse(ConfirmBody, body);
    return guard(() =>
      this.intake.confirm(id, { ...c, start: c.start ? Date.parse(c.start) : undefined, end: c.end ? Date.parse(c.end) : undefined }),
    );
  }
  @Post('review/:id/dismiss') @HttpCode(200) dismiss(@Param('id') id: string) {
    return guard(async () => this.intake.dismiss(id));
  }
}

@Controller('v1/timesheets')
class TimesheetsController {
  constructor(
    @Inject(TOKENS.store) private store: OrderStore,
    @Inject(TOKENS.business) private b: Business,
  ) {}
  @Post(':orderId/reconcile') @HttpCode(200) async reconcile(@Param('orderId') id: string, @Body() body: unknown) {
    const o = await this.store.get(id);
    if (!o) throw new HttpException({ error: 'not found' }, 404);
    const t = parse(TimesheetBody, body);
    return reconcile(o, t.lines, this.b, t.customerRateCents);
  }
}

@Module({
  controllers: [HealthController, OrdersController, IntegrationsController, IntakeController, TimesheetsController],
  providers: [
    { provide: TOKENS.business, useFactory: () => loadBusiness() },
    { provide: TOKENS.roles, useFactory: () => loadRoles() },
    {
      provide: TOKENS.store,
      useFactory: async () => {
        if (!process.env.DATABASE_URL) return new MemoryOrderStore();
        const s = new PgOrderStore(new Pool({ connectionString: process.env.DATABASE_URL }));
        await s.init();
        return s;
      },
    },
    { provide: TOKENS.orders, inject: [TOKENS.store, TOKENS.business], useFactory: (s: OrderStore, b: Business) => new OrderService(s, b) },
    {
      provide: TOKENS.hub,
      inject: [TOKENS.store, TOKENS.orders],
      useFactory: (s: OrderStore, o: OrderService) => new IntegrationHub(s, o),
    },
    { provide: TOKENS.adapters, inject: [TOKENS.roles], useFactory: (r: RoleDictionary) => new Adapters(r) },
    {
      provide: TOKENS.intake,
      inject: [TOKENS.roles, TOKENS.orders, TOKENS.business],
      useFactory: (r: RoleDictionary, o: OrderService, b: Business) => new IntakeAgent(new RuleExtractor(r), o, b),
    },
  ],
})
export class AppModule {}
