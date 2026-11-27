# AGENTS.md

Instructions for people and coding agents changing this repository.

## Commands

| What | Command |
|---|---|
| Unit + property tests (seconds) | `npm test` |
| Integration + API tests | `DATABASE_URL=postgresql://… npm run test:integration` |
| Lint, format, types | `npm run lint && npm run format:check && npm run typecheck` |
| Simulate dev seeds | `npm run sim -- dev` |
| Gate, EVALUATION.md, dashboard, README block | `npm run report` |
| Check held-out still reproduces | `node dist/sim/run.js verify-heldout` |
| Portal | `cd web && npm test && npm run build` |

## Invariants

1. **One order per requisition.** `(source, external_ref)` is unique in the store. Never create an
   order for an external requisition without going through `IntegrationHub` or `OrderService.place`.
2. **Newer revision wins, always.** An event with a version at or below the order's
   `externalVersion` is stale and changes nothing. A cancellation that arrives first leaves a
   tombstone so the late create is stale.
3. **Absence is not cancellation.** A row missing from a Fieldglass snapshot or SFTP file never
   cancels an order; only an explicit status does.
4. **Fees follow the customer's change time.** `lateCancelFee` uses the time the customer changed the
   order (`changedAt`) when the channel sends it, otherwise the time we received it.
5. **Rate disagreements hold the order** before anyone is staffed; a person releases it.
6. **Models draft, code decides, people confirm.** The intake agent never places an order whose
   values are not grounded in the email text or that fails `validateSpec`. Anything else goes to the
   review queue. An LLM extractor may replace `RuleExtractor`; it may not bypass these checks.
7. **Business settings live in `config/`** (`business.json`, `roles.json`, `gate.json`), not in code.
8. **Only `sim/` reads `config/world.json`** and the simulated truth. `src/` never does.
9. **Held-out seeds are run once.** `reports/heldout.lock` holds the hash of the first run. Do not
   delete it, re-run held-out to get better numbers, or tune anything to them. If you study a
   held-out failure, move that seed to dev and ask someone else to pick new held-out seeds.
10. **Generated files are not edited by hand:** `reports/*`, the README block between the
    `results` markers, `docs/dashboard.png`.
11. **The gate is not loosened to pass.** Fix the cause in `src/`, or explain in an ADR why the rule
    was wrong.

## Conventions

- TypeScript strict; NestJS only in `src/api`. Domain code has no framework imports.
- Money in integer cents. Times are epoch milliseconds; Berlin wall-clock conversion only through
  `src/domain/berlin-time.ts` (backend) and `web/src/shared/time` (portal).
- Portal: feature folders (`web/src/features/<feature>`), every colour/space/size/timing from
  `web/src/shared/theme/tokens.css` and `motion.ts`, every data view has loading, error and empty
  states, motion respects reduced-motion.
- Commits: one change per commit, message says why.
