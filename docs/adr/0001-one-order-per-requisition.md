# 0001: One order per requisition, enforced by the database

**Status:** accepted

## Context
Customer VMSs re-send notifications, retry webhooks after timeouts and re-export full files. Two
API instances can receive the same requisition at the same moment.

## Decision
`shift_orders` has `UNIQUE (source, external_ref)`. `insert` uses `ON CONFLICT DO NOTHING` and
returns the existing order; the hub then applies the event as an update. Updates are
compare-and-set on `version` with a bounded retry in `OrderService.amend`.

## Consequences
Duplicates cannot create a second order whatever the caller does. Concurrent amendments are
serialised; the integration test runs eight hubs at once against PostgreSQL. Portal and email orders
without an external reference are not deduplicated by the key (email uses `messageId#index`).
