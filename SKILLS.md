# SKILLS.md

Repeatable tasks, written so a person or a coding agent can follow them.

## Onboard a new customer VMS channel
1. Write an adapter in `src/hub/adapters/` that turns the channel's payload into `ExternalEvent` or
   `Rejected`. Decide what the version is (revision, snapshot sequence, file timestamp).
2. If the channel sends full snapshots, diff them; a missing row is not a cancellation.
3. Add unit tests with real-looking payloads (German formats, BOM, duplicates, out-of-order).
4. Add a controller route in `src/api/app.module.ts` and the source label in `web/src/features/orders/types.ts`.
5. Model the channel's faults in `sim/world.ts`, run `npm run sim -- dev && npm run report`.

## Add a job title
Add the spelling to `config/roles.json` under the role. Never map titles in code. Check the
rejection queue (`GET /v1/integrations/health`) for titles customers actually send.

## Change a business rule (cut-off, minimum hours, tolerance)
Edit `config/business.json`, run `npm test` and the dev simulation, and note the change in the PR
with the before/after table from `reports/EVALUATION.md`.

## Investigate a disputed invoice
1. `GET /v1/orders/:id`: the amendments list shows every change, who sent it, its version and fee.
2. Compare with the customer's VMS history for that requisition.
3. If the fee depends on a change time we did not receive, see `docs/runbooks/fee-dispute.md`.

## Re-run the evaluation after a change
`npm run sim -- dev && npm run report`, then `node dist/sim/run.js verify-heldout` must still pass
if `sim/` did not change. If `sim/` changed on purpose, explain it in an ADR; do not re-run held-out
to replace the lock.

## Release the portal
`cd web && npm ci && npm test && npm run build`; screenshots with the API running and
`node scripts/seed-demo.mjs` loaded.
