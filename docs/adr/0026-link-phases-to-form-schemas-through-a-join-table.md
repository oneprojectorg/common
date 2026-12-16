# 0026. Link phases to form schemas through a join table

Date: 2026-12-07

## Status

Accepted

## Context

A phase points at one form through `formSchemaId` in its config,
`decision_process_phases.data`. A phase must be able to hold more than one
form. [0019](./0019-record-the-template-a-proposal-is-written-under.md) says
that this must stay possible.
[0022](./0022-map-data-between-form-schemas-with-declarative-rules.md) notes
that its `{ type, phaseId }` reference assumes one schema for each type in a
phase. The pointer holds one value for each phase, and no foreign key
protects it.

## Decision

We will link phases to form schemas through a join table between
`decision_process_phases` and `decision_form_schemas`.

- A row means: new data of this type can be created in this phase under this
  form.
- Each row has a `type`, `proposal` or `review`, that names the data created
  under the form. The form row itself has no type.
- One form can be linked to more than one phase.
- The table permits more than one form of a type in a phase. The service layer
  gives one form, and fails when it finds more, until a caller needs more.

## Consequences

- A script copies the values of `formSchemaId` into the table. Then the
  pointer is removed from the phase config. A migration does not copy them.
- A second form in a phase needs no schema change. It needs only decisions in
  the callers that expect one form.
- **Not decided here:** how a voting phase references the form that its
  budget is priced in, the move of rubrics to form rows, and a store of form
  schemas that is not tied to a decision.
