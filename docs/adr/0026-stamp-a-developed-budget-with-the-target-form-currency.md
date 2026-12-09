# 0026. Stamp a developed budget with the target form's currency

Date: 2026-12-08

## Status

Accepted

## Context

[ADR 0022](./0022-map-data-between-form-schemas-with-declarative-rules.md)
maps data from source proposals and reviews into a new developed proposal. Its
amendment of 2026-11-24 sets two rules for `budget`:

- A computed number becomes money in the default currency (USD).
- A cloned source fragment fills the entry document before the written value.

ADR 0022 accepted the first rule as a limit, because production reviews held
amounts in one currency. Now an admin can pin the budget field of a form to
another currency. With the two rules, a budget developed into a euro form keeps
USD. Voting gives no cost to a budget whose currency is not the form's, and a
total over mixed currencies is empty. So the developed proposal costs nothing
on a ballot, and the process shows no budget total.

## Decision

This ADR replaces only the two `budget` rules above, from the amendment of
2026-11-24 to ADR 0022. The rest of ADR 0022 stays in force. In their place:

- The develop prefill stamps `budget` with the currency of the target form,
  through `getTemplateBudgetCurrency`. This applies to a computed number and to
  a copied money value. The amount is not converted.
- The server never clones a `budget` fragment. It writes the stamped value as
  the fragment text, so the entry document and the stored budget have the same
  currency.

The proposal editor follows the same rule: the budget input shows and saves the
currency of the form.

## Consequences

- A developed budget always has the currency of its form, so voting can price
  it and totals can add it.
- A copied amount keeps its number in a new currency: 1,000 USD becomes 1,000
  EUR. The person who develops the proposal must check it. Conversion needs
  exchange rates and a new decision.
- A copied `budget` loses the exact source fragment, for example its key
  order. Only the JSON value is kept.
- A budget saved before an admin changed the form's currency keeps its old
  currency until someone edits it. No production data had this at the time of
  this decision.
