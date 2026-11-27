# AI in the team: how and where

## In the product
The intake agent (ADR 0004) is the pattern: the model drafts, deterministic code checks
(grounding, validation, timing), a person confirms what does not pass. The same pattern fits:
- reading customer rate-card PDFs into proposed rate rows for an account manager to approve;
- suggesting the role mapping for a new job title seen in the rejection queue;
- summarising an order's amendment history for a disputed invoice.

What we measure before turning anything on: wrong automatic actions (must be zero in the
evaluation), share handled without a person, minutes saved. The simulation harness is where a
new model or prompt is compared with the current one, on the same seeds.

## In how we build
At Wells Fargo I built a LangChain + Claude assistant for CI failure investigation, drove its
adoption across 20+ teams' pipelines and measured about 40 % less manual investigation. What made
it stick, and what I would repeat:
- start with one painful, frequent task and measure it before and after;
- keep the human decision where the risk is (here: anything that places or changes an order);
- `AGENTS.md`/`SKILLS.md` in every repo, so coding agents follow the same invariants as people;
- review AI-written code like any other code; the gate and the property tests do not care who
  wrote the change.
