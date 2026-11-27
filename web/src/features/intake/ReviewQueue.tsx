import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { useResource } from '../../shared/api/useResource';
import { REFRESH_MS, TOAST_MS } from '../../shared/config';
import { clock, dayLabel } from '../../shared/time/berlin';
import { dur, ease, enter } from '../../shared/theme/motion';
import { EmptyState, ErrorState, Skeleton } from '../../shared/ui/states';
import { confirmItem, dismissItem, fetchQueue } from './api';
import { highlight } from './highlight';
import { ReviewForm } from './ReviewForm';
import './intake.css';

const FIELD_LABEL: Record<string, string> = { role: 'role', date: 'date', time: 'time', site: 'site' };

export function ReviewQueue() {
  const queue = useResource(fetchQueue, REFRESH_MS);
  const [selected, setSelected] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const items = queue.data ?? [];
  const current = items.find((i) => i.id === selected) ?? items[0];

  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [done]);

  const finish = (message: string) => {
    setDone(message);
    setSelected(null);
    queue.reload();
  };

  return (
    <section aria-labelledby="intake-title">
      <div className="page-head">
        <div>
          <h1 id="intake-title" tabIndex={-1}>
            Order emails to check
          </h1>
          <p className="page-sub">
            The intake agent turns clear emails into orders itself. These it was not sure about; the highlighted words are what it read.
          </p>
        </div>
        <AnimatePresence>
          {done && (
            <motion.p className="toast" role="status" {...enter}>
              {done}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      {queue.status === 'loading' && <Skeleton rows={3} label="Loading the review queue" />}
      {queue.status === 'error' && !queue.data && <ErrorState error={queue.error} onRetry={queue.reload} />}
      {queue.data && items.length === 0 && (
        <EmptyState title="Nothing to check" body="Every order email so far was clear enough to book on its own." />
      )}
      {current && (
        <div className="intake">
          <ol className="inbox" aria-label="Emails waiting">
            <AnimatePresence initial={false}>
              {items.map((i) => (
                <motion.li key={i.id} layout {...enter}>
                  <button className="inbox-item" aria-current={i.id === current.id} onClick={() => setSelected(i.id)}>
                    <span className="inbox-meta mono">
                      {i.customerId} · {dayLabel(i.receivedAt)} {clock(i.receivedAt)}
                    </span>
                    <span className="inbox-preview">{i.text}</span>
                    <span className="inbox-reason">{i.reasons[0]}</span>
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
          <AnimatePresence mode="wait">
            <motion.div
              key={current.id}
              className="review"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: dur.quick, ease: ease.out } }}
              exit={{ opacity: 0, transition: { duration: dur.instant, ease: ease.in } }}
            >
              <blockquote className="email">
                {highlight(current.text, current.draft.evidence).map((s, k) =>
                  s.field ? (
                    <mark key={k} data-field={s.field} title={`read as ${FIELD_LABEL[s.field] ?? s.field}`}>
                      {s.text}
                    </mark>
                  ) : (
                    <span key={k}>{s.text}</span>
                  ),
                )}
              </blockquote>
              <div className="reasons">
                <span className="caps">Why a person should look</span>
                <ul>
                  {current.reasons
                    .filter((r) => !r.startsWith('confidence'))
                    .map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                </ul>
                <span className="mono confidence">confidence {current.draft.confidence.toFixed(2)}</span>
              </div>
              <ReviewForm
                key={current.id}
                item={current}
                onConfirm={async (c) => {
                  await confirmItem(current.id, c);
                  finish('Order created from the email');
                }}
                onDismiss={async () => {
                  await dismissItem(current.id);
                  finish('Marked as not an order');
                }}
              />
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}
