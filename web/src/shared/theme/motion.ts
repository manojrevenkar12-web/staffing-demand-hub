/** Motion tokens for Framer Motion; the CSS side lives in tokens.css. */
export const dur = { instant: 0.1, quick: 0.18, standard: 0.28 } as const;
export const ease = { out: [0.2, 0, 0, 1], in: [0.4, 0, 1, 1], move: [0.4, 0, 0.2, 1] } as const;
export const stagger = 0.04;
export const travel = 8; // px an entering element moves

export const enter = {
  initial: { opacity: 0, y: travel },
  animate: { opacity: 1, y: 0, transition: { duration: dur.standard, ease: ease.out } },
  exit: { opacity: 0, y: -travel / 2, transition: { duration: dur.quick, ease: ease.in } },
};
