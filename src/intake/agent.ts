/**
 * Email intake: extract, validate, decide. A draft becomes an order on its own only when every
 * field was found unambiguously, the values are grounded in the text, the order passes the same
 * validation as the portal, and the shift is not so close that a person should call the customer.
 * Everything else goes to an account manager with the draft filled in and the reasons listed.
 */
import { Business } from '../config';
import { HOUR, InvalidOrder, validateSpec } from '../domain/order';
import { OrderService } from '../orders/service';
import { Draft, Extractor, grounded, IntakeContext } from './extract';

export interface IntakeDecision {
  draft: Draft;
  action: 'auto' | 'review';
  reasons: string[];
  orderId?: string;
}

export interface ReviewItem {
  id: string; // `${messageId}#${index}`
  customerId: string;
  text: string;
  draft: Draft;
  reasons: string[];
  receivedAt: number;
  status: 'open' | 'confirmed' | 'dismissed';
  orderId?: string;
}

export type Correction = Partial<Pick<Draft, 'site' | 'role' | 'headcount' | 'start' | 'end'>>;

export class IntakeAgent {
  /** Drafts waiting for an account manager. In memory here; a table in production. */
  public queue = new Map<string, ReviewItem>();

  constructor(
    private extractor: Extractor,
    private orders: OrderService,
    private b: Business,
  ) {}

  async handle(customerId: string, messageId: string, text: string, ctx: IntakeContext): Promise<IntakeDecision[]> {
    const drafts = this.extractor.extract(text, ctx);
    const out: IntakeDecision[] = [];
    for (const [i, d] of drafts.entries()) {
      const reasons = [...d.notes];
      if (d.confidence < this.b.intake.autoConfirmMinConfidence) reasons.push(`confidence ${d.confidence.toFixed(2)}`);
      if (!grounded(d, text)) reasons.push('values not found verbatim in the email');
      if (d.start !== null && d.start - ctx.receivedAt < 12 * HOUR) reasons.push('starts within 12 hours: call the customer');
      if (d.site && d.role && d.headcount && d.start && d.end) {
        try {
          validateSpec({ site: d.site, role: d.role, headcount: d.headcount, start: d.start, end: d.end }, this.b);
        } catch (e) {
          if (e instanceof InvalidOrder) reasons.push(e.message);
          else throw e;
        }
      }
      if (
        reasons.length === 0 ||
        (reasons.length === d.notes.length && d.confidence >= this.b.intake.autoConfirmMinConfidence && grounded(d, text))
      ) {
        const { order } = await this.orders.place({
          customerId,
          source: 'email',
          externalRef: `${messageId}#${i}`,
          site: d.site!,
          role: d.role,
          start: d.start!,
          end: d.end!,
          headcount: d.headcount!,
        });
        out.push({ draft: d, action: 'auto', reasons, orderId: order.id });
      } else {
        out.push({ draft: d, action: 'review', reasons });
        const id = `${messageId}#${i}`;
        this.queue.set(id, { id, customerId, text, draft: d, reasons, receivedAt: ctx.receivedAt, status: 'open' });
      }
    }
    return out;
  }

  /** The account manager's decision: the corrected draft goes through the same order rules as any other. */
  async confirm(id: string, c: Correction): Promise<ReviewItem> {
    const item = this.queue.get(id);
    if (!item) throw new InvalidOrder(`no review item ${id}`);
    if (item.status !== 'open') return item;
    const d = { ...item.draft, ...Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) };
    if (!d.site || !d.role || !d.headcount || !d.start || !d.end)
      throw new InvalidOrder('site, role, headcount, start and end are required');
    const { order } = await this.orders.place({
      customerId: item.customerId,
      source: 'email',
      externalRef: id,
      site: d.site,
      role: d.role,
      start: d.start,
      end: d.end,
      headcount: d.headcount,
    });
    Object.assign(item, { status: 'confirmed', orderId: order.id, draft: d });
    return item;
  }

  dismiss(id: string): ReviewItem {
    const item = this.queue.get(id);
    if (!item) throw new InvalidOrder(`no review item ${id}`);
    if (item.status === 'open') item.status = 'dismissed';
    return item;
  }
}
