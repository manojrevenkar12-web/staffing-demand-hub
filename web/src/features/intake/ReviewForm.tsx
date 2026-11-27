import { useState } from 'react';
import { HOUR_MS } from '../../shared/config';
import { msToBerlinInputs, berlinToMs } from '../../shared/time/berlin-input';
import { ROLE_LABEL } from '../orders/types';
import { Correction } from './api';
import { ReviewItem } from './types';

export function ReviewForm({
  item,
  onConfirm,
  onDismiss,
}: {
  item: ReviewItem;
  onConfirm: (c: Correction) => Promise<void>;
  onDismiss: () => Promise<void>;
}) {
  const d = item.draft;
  const s = d.start ? msToBerlinInputs(d.start) : { date: '', time: '' };
  const e = d.end ? msToBerlinInputs(d.end) : { date: '', time: '' };
  const [site, setSite] = useState(d.site ?? '');
  const [role, setRole] = useState(d.role);
  const [headcount, setHeadcount] = useState(d.headcount?.toString() ?? '');
  const [date, setDate] = useState(s.date);
  const [from, setFrom] = useState(s.time);
  const [to, setTo] = useState(e.time);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const start = berlinToMs(date, from);
    let end = berlinToMs(date, to);
    if (start === null || end === null) return setError('Date, start and end time are needed.');
    if (end <= start) end += 24 * HOUR_MS; // night shift
    setBusy(true);
    setError(null);
    try {
      await onConfirm({ site, role, headcount: Number(headcount), start: new Date(start).toISOString(), end: new Date(end).toISOString() });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="review-form" onSubmit={submit}>
      <div className="field-grid">
        <label>
          <span className="caps">Headcount</span>
          <input className="mono" inputMode="numeric" value={headcount} onChange={(x) => setHeadcount(x.target.value)} required />
        </label>
        <label>
          <span className="caps">Role</span>
          <select value={role} onChange={(x) => setRole(x.target.value)} required>
            <option value="">Choose…</option>
            {Object.entries(ROLE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field-wide">
          <span className="caps">Site</span>
          <input value={site} onChange={(x) => setSite(x.target.value)} required />
        </label>
        <label>
          <span className="caps">Date</span>
          <input type="date" value={date} onChange={(x) => setDate(x.target.value)} required />
        </label>
        <label>
          <span className="caps">From</span>
          <input type="time" value={from} onChange={(x) => setFrom(x.target.value)} required />
        </label>
        <label>
          <span className="caps">To</span>
          <input type="time" value={to} onChange={(x) => setTo(x.target.value)} required />
        </label>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button" onClick={onDismiss} disabled={busy}>
          Not an order
        </button>
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? 'Creating…' : 'Create order'}
        </button>
      </div>
    </form>
  );
}
