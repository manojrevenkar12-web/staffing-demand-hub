# Roadmap sketch (two quarters)

Agreed with product and account management; ordered by customer impact per effort.

## Quarter 1: stop the avoidable losses
1. **One path for every channel.** Move the existing importers behind the hub, channel by channel,
   with the naive importer and the hub running side by side and diffed for two weeks each.
2. **Rate holds and timesheet checks before invoicing.** Biggest money item in the simulation
   (underbilling and disputes).
3. **Sync health visible to account managers.** Rejected events and absent rows per customer.
4. **Hiring:** one backend engineer with integration experience (EDI/VMS/payments-style
   reconciliation).

## Quarter 2: fewer hands on orders
1. **Email intake to production** for the 20 % of customers who order by email, starting with
   review-only mode, then automatic for drafts that pass every check.
2. **Change timestamps from snapshot customers** to remove the remaining fee errors.
3. **Self-serve VMS onboarding:** adapter config instead of code for CSV-based customers.
4. **On-call load below one page per week** by turning repeated pages into fixes.

## Not now
Worker matching, pricing changes, a new portal design. They belong to other teams or need
evidence we do not have yet.
