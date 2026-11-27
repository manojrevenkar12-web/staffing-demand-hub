import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReviewQueue } from './ReviewQueue';

const item = {
  id: 'm2#0',
  customerId: 'kaufhof-12',
  status: 'open',
  receivedAt: Date.UTC(2026, 11, 3, 8),
  text: 'Hallo, wir bräuchten vielleicht 5 Kommissionierer am 07.12., Zeit folgt noch.',
  reasons: ['time missing', 'the request is hedged (maybe, around, a question)'],
  draft: {
    site: 'Lager Nord',
    role: 'picker',
    headcount: 5,
    start: null,
    end: null,
    confidence: 0.55,
    notes: [],
    evidence: { role: 'Kommissionierer', date: '07.12.' },
  },
};

afterEach(() => vi.unstubAllGlobals());

describe('email review', () => {
  it('shows what the agent read and creates the order once a person fills the gaps', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [item] })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...item, status: 'confirmed', orderId: 'o9' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => [] });
    vi.stubGlobal('fetch', f);
    render(<ReviewQueue />);
    expect(await screen.findByTitle('read as role')).toHaveTextContent('Kommissionierer');
    expect(screen.getAllByText('time missing')).toHaveLength(2); // inbox line and the reasons list
    await userEvent.type(screen.getByLabelText('Date'), '2026-12-07');
    await userEvent.type(screen.getByLabelText('From'), '06:00');
    await userEvent.type(screen.getByLabelText('To'), '14:00');
    await userEvent.click(screen.getByRole('button', { name: 'Create order' }));
    const [, init] = f.mock.calls[1];
    expect(JSON.parse(init.body)).toMatchObject({
      headcount: 5,
      role: 'picker',
      start: '2026-12-07T05:00:00.000Z',
      end: '2026-12-07T13:00:00.000Z',
    });
    expect(await screen.findByText('Order created from the email')).toBeInTheDocument();
    expect(await screen.findByText('Nothing to check')).toBeInTheDocument();
  });
});
