import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { useMemo, useState } from 'react';
import { useResource } from '../../shared/api/useResource';
import { REFRESH_MS } from '../../shared/config';
import { dayLabel } from '../../shared/time/berlin';
import { dur, ease } from '../../shared/theme/motion';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states';
import { fetchOrders, releaseOrder } from './api';
import { columns, euro, Filter, summarize } from './board';
import { ShiftCard } from './ShiftCard';
import { Source, SOURCE_LABEL } from './types';
import './orders.css';

const FILTERS: Array<[Filter, string]> = [
  ['all', 'All shifts'],
  ['attention', 'Needs a person'],
  ['open', 'Open'],
  ['cancelled', 'Cancelled'],
];

export function OrdersBoard() {
  const orders = useResource(fetchOrders, REFRESH_MS);
  const [filter, setFilter] = useState<Filter>('all');
  const [source, setSource] = useState<Source | 'all'>('all');
  const cols = useMemo(() => (orders.data ? columns(orders.data, filter, source) : []), [orders.data, filter, source]);
  const sum = orders.data ? summarize(orders.data) : null;

  const release = async (id: string) => {
    await releaseOrder(id);
    orders.reload();
  };

  return (
    <section aria-labelledby="orders-title">
      <div className="page-head">
        <div>
          <h1 id="orders-title" tabIndex={-1}>
            Shift orders
          </h1>
          <p className="page-sub">Every channel lands here once: portal, email, Beeline, Fieldglass and customer files.</p>
        </div>
        {sum && (
          <dl className="figures">
            <div>
              <dt className="caps">Open shifts</dt>
              <dd className="mono">{sum.open}</dd>
            </div>
            <div>
              <dt className="caps">Workers to staff</dt>
              <dd className="mono">{sum.workers}</dd>
            </div>
            <div className={sum.held ? 'figure--signal' : ''}>
              <dt className="caps">On hold</dt>
              <dd className="mono">{sum.held}</dd>
            </div>
            <div>
              <dt className="caps">Cut-off fees</dt>
              <dd className="mono">{euro(sum.feesCents)}</dd>
            </div>
          </dl>
        )}
      </div>

      <div className="toolbar" role="toolbar" aria-label="Filter shifts">
        <div className="segmented">
          <LayoutGroup id="filter">
            {FILTERS.map(([f, label]) => (
              <button key={f} className="segment" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {filter === f && (
                  <motion.span layoutId="segment-pill" className="segment-pill" transition={{ duration: dur.standard, ease: ease.move }} />
                )}
                <span className="segment-label">{label}</span>
              </button>
            ))}
          </LayoutGroup>
        </div>
        <label className="select">
          <span className="caps">Channel</span>
          <select value={source} onChange={(e) => setSource(e.target.value as Source | 'all')}>
            <option value="all">All channels</option>
            {Object.entries(SOURCE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>

      {orders.status === 'loading' && <Skeleton rows={4} label="Loading shift orders" />}
      {orders.status === 'error' && !orders.data && <ErrorState error={orders.error} onRetry={orders.reload} />}
      {orders.data && cols.length === 0 && (
        <EmptyState
          title={orders.data.length === 0 ? 'No shift orders yet' : 'Nothing matches this filter'}
          body={
            orders.data.length === 0
              ? 'Orders appear as soon as a customer system, file or email sends one.'
              : 'Try another filter or channel.'
          }
        />
      )}
      {cols.length > 0 && (
        <div className="board">
          {cols.map((c) => (
            <div key={c.day} className="column">
              <h2 className="column-head">
                <span>{dayLabel(c.first)}</span>
                <span className="mono column-workers">{c.workers} workers</span>
              </h2>
              <AnimatePresence initial={false} mode="popLayout">
                {c.orders.map((o) => (
                  <ShiftCard key={o.id} order={o} onRelease={release} />
                ))}
              </AnimatePresence>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
