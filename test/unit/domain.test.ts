import { describe, expect, it } from 'vitest';
import { berlin, berlinParts } from '../../src/domain/berlin-time';
import { applyChange, HOUR, InvalidOrder, lateCancelFee, ShiftOrder, validateSpec } from '../../src/domain/order';
import { roleForTitle } from '../../src/domain/roles';
import { b, roles, START } from '../helpers/fixtures';

const order: ShiftOrder = {
  id: 'o1',
  customerId: 'c1',
  source: 'portal',
  externalRef: null,
  externalVersion: 0,
  rateCents: b.rateCards.picker,
  status: 'OPEN',
  holdReason: null,
  version: 0,
  lateCancelFeeCents: 0,
  amendments: [],
  createdAt: START - 96 * HOUR,
  site: 'Halle 3',
  role: 'picker',
  start: START,
  end: START + 8 * HOUR,
  headcount: 10,
};

describe('berlin time', () => {
  it('handles both sides of the DST switch', () => {
    expect(new Date(berlin(2026, 7, 1, 6, 0)).toISOString()).toBe('2026-07-01T04:00:00.000Z');
    expect(new Date(berlin(2026, 12, 1, 6, 0)).toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(berlinParts(berlin(2027, 3, 28, 4, 0))).toMatchObject({ day: 28, hour: 4 });
  });
});

describe('order rules', () => {
  it('rejects bad specs', () => {
    expect(() => validateSpec({ ...order, headcount: 0 }, b)).toThrow(InvalidOrder);
    expect(() => validateSpec({ ...order, role: 'astronaut' }, b)).toThrow(/unknown role/);
    expect(() => validateSpec({ ...order, end: order.start }, b)).toThrow(/after it starts/);
    expect(() => validateSpec({ ...order, end: order.start + 13 * HOUR }, b)).toThrow(/12 hours/);
  });

  it('charges the cut-off fee only inside the cut-off and only for removed workers', () => {
    const fee = b.lateCancelBillableHours * order.rateCents;
    expect(lateCancelFee(order, 3, START - 25 * HOUR, b)).toBe(0);
    expect(lateCancelFee(order, 3, START - 23 * HOUR, b)).toBe(3 * fee);
    expect(lateCancelFee(order, -2, START - 2 * HOUR, b)).toBe(0);
  });

  it('records every change as an amendment with its fee', () => {
    const cut = applyChange(order, { headcount: 6 }, START - 10 * HOUR, 2, 'portal', b);
    expect(cut.headcount).toBe(6);
    expect(cut.lateCancelFeeCents).toBe(4 * b.lateCancelBillableHours * order.rateCents);
    const gone = applyChange(cut, { cancelled: true }, START - 5 * HOUR, 3, 'portal', b);
    expect(gone.status).toBe('CANCELLED');
    expect(gone.amendments.map((a) => a.version)).toEqual([2, 3]);
    expect(applyChange(gone, { headcount: 20 }, START - HOUR, 4, 'portal', b)).toBe(gone); // cancelled is final
  });
});

describe('role dictionary', () => {
  it('maps German and English titles, and refuses unknown ones', () => {
    expect(roleForTitle('Kommissionierer (m/w/d)', roles)).toBe('picker');
    expect(roleForTitle('Staplerfahrer', roles)).toBe('forklift');
    expect(roleForTitle('Order Picker', roles)).toBe('picker');
    expect(roleForTitle('Astronaut', roles)).toBeNull();
  });
});
