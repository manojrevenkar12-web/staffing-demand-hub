# 0002: The newest revision wins; cancellations leave tombstones

**Status:** accepted

## Context
Notifications arrive out of order. A cancellation can arrive before the requisition it cancels
(different queues on the customer side). Snapshot exports have no revisions at all.

## Decision
Every event carries a version: the VMS revision, the snapshot sequence or the file sequence. An event
at or below the order's `externalVersion` is stale. A cancellation for an unknown requisition creates
a cancelled tombstone with that version, so the late create is stale. Snapshot rows that disappear do
nothing; only an explicit status cancels.

## Consequences
The final state does not depend on delivery order (property test: any permutation with duplicates
converges on the last revision). A customer who removes rows instead of cancelling them keeps
workers booked; the sync-health view shows absent rows so an account manager can ask.
