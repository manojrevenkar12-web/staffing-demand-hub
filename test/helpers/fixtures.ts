import { loadBusiness } from '../../src/config';
import { berlin } from '../../src/domain/berlin-time';
import { HOUR } from '../../src/domain/order';
import { loadRoles } from '../../src/domain/roles';
import { BeelineRequisition } from '../../src/hub/adapters/beeline';
import { IntegrationHub } from '../../src/hub/hub';
import { OrderService } from '../../src/orders/service';
import { MemoryOrderStore, OrderStore } from '../../src/orders/store';

export const b = loadBusiness();
export const roles = loadRoles();
export const START = berlin(2026, 12, 7, 6, 0);

export function setup(store: OrderStore = new MemoryOrderStore(), now = () => START - 72 * HOUR) {
  const orders = new OrderService(store, b, now);
  return { store, orders, hub: new IntegrationHub(store, orders) };
}

export function req(revision: number, over: Partial<BeelineRequisition> = {}): BeelineRequisition {
  return {
    requisitionId: 'REQ-1',
    revision,
    status: 'OPEN',
    site: 'DC Berlin-Süd',
    jobTitle: 'Kommissionierer',
    startUtc: new Date(START).toISOString(),
    endUtc: new Date(START + 8 * HOUR).toISOString(),
    positions: 10,
    billRate: b.rateCards.picker / 100,
    ...over,
  };
}
