# 0003: Cut-off fees use the customer's change time

**Status:** accepted

## Context
A cancellation made 30 hours before the shift but delivered 20 hours before it is outside the
cut-off. Billing it as late creates a disputed invoice; not billing a real late cancellation loses
revenue (the naive importers lose about €440k on the dev seeds).

## Decision
`lateCancelFee` uses `changedAt` when the channel sends it (Beeline `updatedAt`), otherwise the
receive time. The fee is stored on the amendment, so the invoice can show why.

## Consequences
Channels without a change time (Fieldglass snapshots) are billed on receive time; this is the
remaining `fee_error_share` of 2–3 %. Asking those customers for a change timestamp column is on
the roadmap.
