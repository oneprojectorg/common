# 0026. Use one budget currency per process

Date: 2026-12-08

## Status

Accepted

## Context

An admin can now set a proposal form's budget to euros, or any other currency.
Two parts of the product ignored that setting:

- The budget input on the proposal form always showed and saved US dollars.
- When someone develops a new proposal from existing proposals and their
  reviews, [ADR 0022](./0022-map-data-between-form-schemas-with-declarative-rules.md)
  makes a budget worked out from review costs use the default currency, US
  dollars.

A budget in the wrong currency breaks things people rely on. Voting treats it as
having no cost, so the proposal looks free on the ballot. A budget total can't
add up mixed currencies, so the process shows no total at all.

A process asks for money in one currency. A proposal submitted in euros is not
developed into a proposal in dollars.

## Decision

A process has one budget currency. Every proposal form in the process uses it,
in every phase.

- The budget input shows that currency and saves amounts in it.
- A developed proposal's budget takes it. This replaces the US-dollar default in
  ADR 0022 for a budget worked out from review costs. The rest of ADR 0022 still
  applies.
- The server writes a developed budget in the currency of the form it is
  developed into, also when the budget is copied from a source proposal. When
  the forms agree, the copy is unchanged.

## Consequences

- Voting can price every budget and totals can add them up.
- The admin UI does not enforce the rule yet: each phase's form has its own
  currency setting. Until it does, the server's rewrite keeps a developed budget
  in its form's currency. The amount is not converted, so a 1,000 USD source
  becomes 1,000 EUR. Conversion would need exchange rates, and that is a
  separate decision.
- A copied budget carries over only its amount and currency.
- If an admin changes the currency after people have entered budgets, those
  budgets keep their old currency until someone edits them. When this was
  decided, no real proposal was in that state.
