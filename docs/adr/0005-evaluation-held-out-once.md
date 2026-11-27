# 0005: Evaluate against a simulated world, with held-out seeds run once

**Status:** accepted

## Context
Integration bugs show up as money and missing workers, weeks later. Unit tests check the rules we
thought of, not the combinations customers produce.

## Decision
`sim/world.ts` generates customers, true orders and every channel's deliveries, including their
faults. Each design (naive importers, hub, hub with manual email entry) meets the same world. The
gate (`config/gate.json`) runs on dev seeds; held-out seeds ran once and are locked by hash. CI
re-runs them and checks they reproduce.

## Consequences
One world bug (a change dated before its order existed) was found on dev and fixed before the
held-out run. Numbers are only as realistic as the fault model; see Limits in the README.
