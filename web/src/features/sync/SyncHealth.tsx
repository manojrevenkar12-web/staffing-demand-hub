import { motion } from 'framer-motion';
import { useResource } from '../../shared/api/useResource';
import { REFRESH_MS } from '../../shared/config';
import { clock } from '../../shared/time/berlin';
import { dur, ease, stagger } from '../../shared/theme/motion';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states';
import { SOURCE_LABEL, Source } from '../orders/types';
import { fetchHealth } from './api';
import { DRAWN, RESULT_LABEL } from './types';
import './sync.css';

export function SyncHealthView() {
  const health = useResource(fetchHealth, REFRESH_MS);
  const sources = health.data ? Object.entries(health.data.bySource).filter(([s]) => s !== 'portal' && s !== 'email') : [];

  return (
    <section aria-labelledby="sync-title">
      <div className="page-head">
        <div>
          <h1 id="sync-title" tabIndex={-1}>
            Customer system sync
          </h1>
          <p className="page-sub">What each customer system sent, what the hub did with it, and what it could not read.</p>
        </div>
      </div>
      {health.status === 'loading' && <Skeleton rows={3} label="Loading sync health" />}
      {health.status === 'error' && !health.data && <ErrorState error={health.error} onRetry={health.reload} />}
      {health.data && sources.length === 0 && (
        <EmptyState
          title="No customer system has sent anything yet"
          body="Beeline, Fieldglass and SFTP deliveries show up here as they arrive."
        />
      )}
      {sources.length > 0 && (
        <div className="channels">
          {sources.map(([source, s], i) => {
            const total = DRAWN.reduce((n, r) => n + s.counts[r], 0);
            return (
              <article key={source} className="channel">
                <header className="channel-head">
                  <h2>{SOURCE_LABEL[source as Source] ?? source}</h2>
                  <span className="mono channel-last">{s.lastAt ? `last ${clock(s.lastAt)}` : 'nothing yet'}</span>
                </header>
                <p className="mono channel-total">{total} events</p>
                <div className="bar" role="img" aria-label={DRAWN.map((r) => `${s.counts[r]} ${RESULT_LABEL[r]}`).join(', ')}>
                  {DRAWN.filter((r) => s.counts[r] > 0).map((r) => (
                    <motion.span
                      key={r}
                      className={`bar-seg bar-seg--${r}`}
                      style={{ flexGrow: s.counts[r] }}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: dur.standard, ease: ease.out, delay: i * stagger }}
                    />
                  ))}
                </div>
                <dl className="channel-counts">
                  {DRAWN.map((r) => (
                    <div key={r} className={s.counts[r] === 0 ? 'is-zero' : ''}>
                      <dt>
                        <i className={`dot bar-seg--${r}`} aria-hidden />
                        {RESULT_LABEL[r]}
                      </dt>
                      <dd className="mono">{s.counts[r]}</dd>
                    </div>
                  ))}
                </dl>
              </article>
            );
          })}
        </div>
      )}
      {health.data && (
        <div className="rejected">
          <h2>
            Could not read <span className="mono">{health.data.rejected.length}</span>
          </h2>
          {health.data.rejected.length === 0 ? (
            <p className="page-sub">Every delivery so far was readable.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th className="caps">Channel</th>
                  <th className="caps">Customer</th>
                  <th className="caps">Reference</th>
                  <th className="caps">Reason</th>
                  <th className="caps">Raw</th>
                </tr>
              </thead>
              <tbody>
                {health.data.rejected.map((r, k) => (
                  <tr key={k}>
                    <td>{SOURCE_LABEL[r.source as Source] ?? r.source}</td>
                    <td className="mono">{r.customerId}</td>
                    <td className="mono">{r.ref}</td>
                    <td>{r.reason}</td>
                    <td className="mono raw">{r.raw}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
