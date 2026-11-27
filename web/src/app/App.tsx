import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { OrdersBoard } from '../features/orders/OrdersBoard';
import { ReviewQueue } from '../features/intake/ReviewQueue';
import { SyncHealthView } from '../features/sync/SyncHealth';
import { clock, dayLabel } from '../shared/time/berlin';
import { dur, ease, travel } from '../shared/theme/motion';
import { CLOCK_MS } from '../shared/config';
import { Route, routeFromHash, ROUTES } from './routes';
import './app.css';

const VIEWS: Record<Route, () => React.JSX.Element> = { orders: OrdersBoard, intake: ReviewQueue, sync: SyncHealthView };

export function App() {
  const [route, setRoute] = useState<Route>(() => routeFromHash(window.location.hash));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    const t = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => {
      window.removeEventListener('hashchange', onHash);
      clearInterval(t);
    };
  }, []);

  const View = VIEWS[route];
  return (
    <MotionConfig reducedMotion="user">
      <div className="shell">
        <aside className="rail">
          <div className="brand">
            <span className="brand-mark" aria-hidden>
              ▚
            </span>
            <span>
              Demand desk
              <small className="caps">staffing-demand-hub</small>
            </span>
          </div>
          <nav aria-label="Sections">
            {ROUTES.map((r) => (
              <a key={r.path} href={`#/${r.path}`} className="nav-link" aria-current={route === r.path ? 'page' : undefined}>
                {route === r.path && (
                  <motion.span layoutId="nav-active" className="nav-active" transition={{ duration: dur.standard, ease: ease.move }} />
                )}
                <span className="nav-label">{r.label}</span>
                <span className="nav-hint">{r.hint}</span>
              </a>
            ))}
          </nav>
          <div className="rail-clock">
            <span className="caps">Berlin</span>
            <span className="mono">
              {dayLabel(now)} · {clock(now)}
            </span>
          </div>
        </aside>
        <main className="main">
          <AnimatePresence mode="wait">
            <motion.div
              key={route}
              initial={{ opacity: 0, x: travel }}
              animate={{ opacity: 1, x: 0, transition: { duration: dur.standard, ease: ease.out } }}
              exit={{ opacity: 0, transition: { duration: dur.quick, ease: ease.in } }}
              onAnimationComplete={() => {
                // after a section change, focus lands on the new section's heading
                if (window.location.hash) document.querySelector<HTMLElement>('main h1')?.focus();
              }}
            >
              <View />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </MotionConfig>
  );
}
