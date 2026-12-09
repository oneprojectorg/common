# 0026. Stamp a developed budget with the target form's currency

Date: 2026-12-08

## Status

Accepted

## Context

When someone develops a new proposal from existing proposals and their reviews,
[ADR 0022](./0022-map-data-between-form-schemas-with-declarative-rules.md)
decides how the new proposal gets pre-filled. Its amendment of 2026-11-24 added
two rules for the budget:

- When the budget is worked out from review costs, it is always in US dollars.
- When the budget is copied from a source proposal, the copy is taken as-is,
  currency included, and it wins over anything the server would have written.

Dollars-only was a known shortcut at the time, because every real review used
one currency. That no longer holds: an admin can now set a form's budget to
euros, or any other currency. Under the old rules, a proposal developed into a
euro form still ends up with a dollar budget. That breaks things people rely
on. Voting treats a budget in the wrong currency as having no cost, so the
proposal looks free on the ballot. And a budget total can't add up mixed
currencies, so the process shows no total at all.

## Decision

We replace those two budget rules. Everything else in ADR 0022 still applies.

- A developed proposal's budget always takes the currency of the form it is
  developed into. That goes for a budget worked out from review costs and for
  one copied from a source. We change the currency label only; we don't convert
  the amount.
- The server no longer copies the source's budget as-is. It writes the
  re-labelled budget instead, so what the editor shows and what is stored agree.

The proposal form follows the same rule: the budget input shows the form's
currency and saves amounts in it.

## Consequences

- A developed budget is always in its form's currency, so voting can price it
  and totals can add it up.
- Amounts aren't converted. A copied 1,000 USD becomes 1,000 EUR, and the
  person developing the proposal has to check the number. Real conversion would
  need exchange rates, and that is a separate decision.
- The copied budget is rewritten rather than copied byte for byte. Only the
  amount and currency carry over; anything else in the source's stored value is
  dropped.
- If an admin changes a form's currency after people have entered budgets,
  those budgets keep their old currency until someone edits them. When this was
  decided, no real proposal was in that state.
