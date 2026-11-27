import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrdersBoard } from './OrdersBoard';

const order = {
  id: 'o1',
  customerId: 'c',
  site: 'DC Berlin-Süd',
  role: 'picker',
  start: Date.UTC(2026, 11, 7, 5),
  end: Date.UTC(2026, 11, 7, 13),
  headcount: 10,
  source: 'vms:beeline',
  externalRef: 'REQ-1',
  externalVersion: 2,
  rateCents: 2450,
  status: 'ON_HOLD',
  holdReason: 'rate mismatch: customer system 2200, rate card 2450',
  lateCancelFeeCents: 0,
  amendments: [],
};

function respond(...bodies: Array<{ ok: boolean; body: unknown }>) {
  const f = vi.fn();
  for (const b of bodies) f.mockResolvedValueOnce({ ok: b.ok, status: b.ok ? 200 : 503, statusText: 'x', json: async () => b.body });
  vi.stubGlobal('fetch', f);
  return f;
}

afterEach(() => vi.unstubAllGlobals());

describe('orders board', () => {
  it('shows a skeleton, then the empty state', async () => {
    respond({ ok: true, body: [] });
    render(<OrdersBoard />);
    expect(screen.getByRole('status', { name: 'Loading shift orders' })).toBeInTheDocument();
    expect(await screen.findByText('No shift orders yet')).toBeInTheDocument();
  });

  it('shows the error and recovers on retry', async () => {
    respond({ ok: false, body: { error: 'database unavailable' } }, { ok: true, body: [order] });
    render(<OrdersBoard />);
    expect(await screen.findByRole('alert')).toHaveTextContent('database unavailable');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/rate mismatch/)).toBeInTheDocument();
  });

  it('releases a held order', async () => {
    const f = respond(
      { ok: true, body: [order] },
      { ok: true, body: { ...order, status: 'OPEN' } },
      { ok: true, body: [{ ...order, status: 'OPEN', holdReason: null }] },
    );
    render(<OrdersBoard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Checked, release' }));
    expect(f).toHaveBeenCalledWith('/v1/orders/o1/release', expect.objectContaining({ method: 'POST' }));
    await vi.waitFor(() => expect(screen.queryByText(/rate mismatch/)).not.toBeInTheDocument());
  });
});
