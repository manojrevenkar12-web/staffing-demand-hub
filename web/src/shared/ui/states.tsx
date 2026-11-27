import { motion } from 'framer-motion';
import { dur, ease } from '../theme/motion';
import './states.css';

export function Skeleton({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <div className="skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-block">
          <span className="skeleton-line skeleton-line--short" />
          <span className="skeleton-line" />
          <span className="skeleton-line skeleton-line--mid" />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <motion.div
      className="state state--error"
      role="alert"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: dur.quick, ease: ease.out }}
    >
      <p className="state-title">Could not reach the order service</p>
      <p className="state-body mono">{error.message}</p>
      <button className="button" onClick={onRetry}>
        Try again
      </button>
    </motion.div>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="state">
      <p className="state-title">{title}</p>
      <p className="state-body">{body}</p>
    </div>
  );
}
