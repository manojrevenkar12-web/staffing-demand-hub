# 0004: The intake agent drafts; code decides; people confirm the rest

**Status:** accepted

## Context
About a fifth of orders from smaller customers arrive as emails. Typing them costs account-manager
time; an extraction error sends the wrong people to the wrong place.

## Decision
The `Extractor` turns an email into drafts with the evidence for each field. A draft becomes an
order on its own only if confidence ≥ `intake.autoConfirmMinConfidence`, every value is found in the
email (`grounded`), it passes `validateSpec`, and the shift is more than 12 hours away. Everything
else goes to the review queue with the reasons. The first extractor is rules; an LLM extractor can
replace it behind the same interface and the same checks.

## Consequences
In the simulation ~89–90 % of emails are booked without a person and none wrongly
(`emails_wrong_auto` = 0 is a gate rule). Polite questions ("Could you send…?") count as hedged and
go to review; that costs a few minutes and is the safe side.
