# Runbook: a customer disputes a cut-off fee

1. `GET /v1/orders/:id` and read `amendments`: each has the time we used, the version, the origin
   (`vms:beeline#4`) and the fee.
2. If the origin is Beeline, the time is the customer's own `updatedAt`; share it with them.
3. If the origin is a Fieldglass snapshot or SFTP file, the time is when the file reached us. If the
   customer shows the change was made earlier, outside the cut-off, credit the fee: the channel did
   not give us the change time (ADR 0003).
4. Record the case; repeated cases for one customer move them up the roadmap item for change
   timestamps.
