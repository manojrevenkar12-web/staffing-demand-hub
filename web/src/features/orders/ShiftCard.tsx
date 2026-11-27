import { motion } from 'framer-motion';
import { useState } from 'react';
import { span } from '../../shared/time/berlin';
import { enter } from '../../shared/theme/motion';
import { euro } from './board';
import { ROLE_LABEL, ShiftOrder, SOURCE_LABEL } from './types';

export function ShiftCard({ order, onRelease }: { order: ShiftOrder; onRelease: (id: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const changes = order.amendments.length;
  const release = async () => {
    setBusy(true);
    try {
      await onRelease(order.id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <motion.article
      layout
      className={`shift shift--${order.status.toLowerCase()}`}
      {...enter}
      aria-label={`${order.headcount} ${ROLE_LABEL[order.role] ?? order.role} at ${order.site}`}
    >
      <header className="shift-head">
        <span className="mono shift-time">{span(order.start, order.end)}</span>
        <span className="shift-source">{SOURCE_LABEL[order.source]}</span>
      </header>
      <div className="shift-body">
        <span className="mono shift-count">{order.headcount}</span>
        <div>
          <div className="shift-role">{ROLE_LABEL[order.role] ?? order.role}</div>
          <div className="shift-site">{order.site}</div>
        </div>
      </div>
      <footer className="shift-foot">
        <span className="mono">
          {order.externalRef ? `${order.externalRef} · rev ${order.externalVersion}` : 'direct'}
          {changes > 0 && ` · ${changes} change${changes > 1 ? 's' : ''}`}
        </span>
        {order.lateCancelFeeCents > 0 && <span className="shift-fee mono">fee {euro(order.lateCancelFeeCents)}</span>}
      </footer>
      {order.status === 'ON_HOLD' && (
        <div className="shift-hold">
          <p>{order.holdReason}</p>
          <button className="button" onClick={release} disabled={busy}>
            {busy ? 'Releasing…' : 'Checked, release'}
          </button>
        </div>
      )}
      {order.status === 'CANCELLED' && <p className="shift-cancelled caps">Cancelled</p>}
    </motion.article>
  );
}
