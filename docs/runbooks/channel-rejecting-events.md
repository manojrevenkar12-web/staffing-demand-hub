# Runbook: a channel is rejecting events

**Signal:** `sdh_hub_events_total{result="rejected"}` for one source rises, or the sync-health view
shows new rows under "Could not read".

1. Open `GET /v1/integrations/health` (or the System sync page) and read the newest reasons.
2. **Unknown job title:** add the spelling to `config/roles.json`, deploy, ask the customer to
   re-send (Beeline) or wait for the next snapshot/file (Fieldglass, SFTP).
3. **Unexpected header / missing columns:** the customer changed their export. Do not guess the
   columns. Contact the account manager; until fixed, nothing from that file is applied, so check
   whether shifts in the next 24 hours need a manual call.
4. **Bad date or number:** usually a manual edit in the customer's file. Same as 3.
5. After the fix, confirm the next delivery is applied (counts move to created/amended).
