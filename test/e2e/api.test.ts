import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/api/app.module';
import { HOUR } from '../../src/domain/order';
import { req } from '../helpers/fixtures';

let app: INestApplication;
const future = Date.now() + 96 * HOUR;

beforeAll(async () => {
  delete process.env.DATABASE_URL;
  const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = m.createNestApplication();
  await app.init();
});
afterAll(async () => app.close());

describe('HTTP API', () => {
  it('places, amends and cancels a portal order', async () => {
    const s = request(app.getHttpServer());
    const placed = await s
      .post('/v1/orders')
      .send({
        customerId: 'c1',
        site: 'Halle 3',
        role: 'picker',
        headcount: 4,
        start: new Date(future).toISOString(),
        end: new Date(future + 8 * HOUR).toISOString(),
      })
      .expect(201);
    await s.patch(`/v1/orders/${placed.body.id}`).send({ headcount: 6 }).expect(200);
    const cancelled = await s.post(`/v1/orders/${placed.body.id}/cancel`).expect(200);
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', lateCancelFeeCents: 0 });
    expect(cancelled.body.amendments).toHaveLength(2);
  });

  it('refuses invalid orders with 422', async () => {
    const s = request(app.getHttpServer());
    await s.post('/v1/orders').send({ customerId: 'c1' }).expect(422);
    const bad = await s
      .post('/v1/orders')
      .send({
        customerId: 'c1',
        site: 'Halle 3',
        role: 'astronaut',
        headcount: 4,
        start: new Date(future).toISOString(),
        end: new Date(future + 8 * HOUR).toISOString(),
      })
      .expect(422);
    expect(bad.body.error).toMatch(/unknown role/);
  });

  it('takes Beeline notifications idempotently and reports sync health', async () => {
    const s = request(app.getHttpServer());
    const body = req(1, {
      requisitionId: 'E2E-1',
      startUtc: new Date(future).toISOString(),
      endUtc: new Date(future + 8 * HOUR).toISOString(),
    });
    expect((await s.post('/v1/integrations/beeline/acme').send(body).expect(200)).body.results).toEqual(['created']);
    expect((await s.post('/v1/integrations/beeline/acme').send(body).expect(200)).body.results).toEqual(['stale']);
    const h = await s.get('/v1/integrations/health').expect(200);
    expect(h.body.counts).toMatchObject({ created: 1, stale: 1 });
    expect((await s.get('/metrics').expect(200)).text).toContain('sdh_hub_events_total');
  });

  it('auto-confirms a clear email and sends a vague one to review', async () => {
    const s = request(app.getHttpServer());
    const d = new Date(future + 48 * HOUR);
    const date = `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.`;
    const clear = await s
      .post('/v1/intake/email')
      .send({
        customerId: 'c2',
        messageId: 'm1',
        sites: ['Halle 3'],
        text: `Hallo, wir brauchen am ${date} 12 Kommissionierer in Halle 3 von 6 bis 14 Uhr.`,
      })
      .expect(201);
    expect(clear.body[0]).toMatchObject({ action: 'auto' });
    const vague = await s
      .post('/v1/intake/email')
      .send({
        customerId: 'c2',
        messageId: 'm2',
        sites: ['Halle 3'],
        text: `Hallo, wir bräuchten vielleicht ein paar Leute am ${date}, Zeit folgt noch.`,
      })
      .expect(201);
    expect(vague.body[0].action).toBe('review');
  });
});

describe('intake review queue', () => {
  it('lets an account manager complete a vague email into an order', async () => {
    const s = request(app.getHttpServer());
    const d = new Date(future + 72 * HOUR);
    const date = `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.`;
    const r = await s
      .post('/v1/intake/email')
      .send({
        customerId: 'c3',
        messageId: 'm9',
        sites: ['Halle 3'],
        text: `Hallo, wir bräuchten vielleicht 5 Kommissionierer in Halle 3 am ${date}, Zeit folgt noch.`,
      })
      .expect(201);
    expect(r.body[0].action).toBe('review');
    const open = await s.get('/v1/intake/review').expect(200);
    expect(open.body.map((i: { id: string }) => i.id)).toContain('m9#0');
    await s.post('/v1/intake/review/m9%230/confirm').send({}).expect(422); // still no times
    const start = new Date(future + 72 * HOUR).toISOString();
    const end = new Date(future + 80 * HOUR).toISOString();
    const done = await s.post('/v1/intake/review/m9%230/confirm').send({ start, end }).expect(200);
    expect(done.body).toMatchObject({ status: 'confirmed', orderId: expect.any(String) });
    expect((await s.get(`/v1/orders/${done.body.orderId}`).expect(200)).body).toMatchObject({ source: 'email', headcount: 5 });
  });
});
