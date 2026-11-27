# How I would run the Demand team

Written for an Engineering Manager role that owns the B2B side: customer portal, order engine,
VMS integrations and the tools account managers use. It is a plan, not a record; where I refer to
what I have done, it is from leading a team of eight at Wells Fargo.

## What the team owns, measured by the customer
| Outcome | Measure | Where it comes from in this repo |
|---|---|---|
| Customers get the workers they ordered | shifts staffed exactly as ordered; missing workers | `correct_share`, `missed_workers` |
| Nobody is sent to a shift that no longer exists | workers to cancelled shifts we could have stopped | `workers_to_cancelled_avoidable` |
| We bill what was agreed, once | unbilled fees, underbilling, disputes | `fees_unbilled_eur`, `underbilled_eur`, `invoice_disputes` |
| Account managers spend time on customers, not fixes | ops hours per 1,000 orders | `ops_hours` |
| Integrations are boring | time to onboard a VMS customer; rejected events per week | sync health |

## Player-coach
- I ship code regularly, mostly on the paths nobody else wants to own: test harnesses, migration
  scripts, the evaluation. I stay off the critical path of a sprint commitment.
- I review every design that touches money or the order state machine; the ADRs in `docs/adr`
  are the format.
- Two-week cadence: planning with product on outcomes (table above), not tickets; a demo every
  second Friday to account management, because they find the integration bugs first.

## People
- Weekly 1:1s with a written agenda the engineer owns; quarterly growth goals tied to the work
  (e.g. "owns the Fieldglass onboarding end to end").
- Underperformance is handled early and in writing: the expectation, the example, the support,
  the date we look again.
- Hiring: a work-sample exercise from this domain (diff two snapshot files, decide what changed)
  instead of puzzles; structured scorecards; I have interviewed about 50 candidates and made
  hiring decisions for my team.

## On-call
- One primary, one secondary per week across backend engineers; the EM is the escalation, not
  the primary.
- Pages only for customer impact: rejected-event rate per channel, orders on hold older than an
  hour, dispatch running against an order changed in the last two hours. Runbooks in
  `docs/runbooks`.
- Every page gets a short write-up; repeated pages become roadmap items.
