# 0027. Count an imported external ballot as a vote submission without a voter profile

Date: 2026-12-23

## Status

Accepted

## Context

[ADR 0025](./0025-record-external-ballots-as-batches.md) records the printed
ballots Common issues as batches, and defers how Common reads and counts a
returned ballot. An admin now photographs or scans the returned sheets and
Common reads them.

A returned sheet has no voter: the number on it is its only identity. Every
tally reads `decisions_vote_submissions` joined to `decisions_vote_proposals`,
and that table required a voter profile, unique per decision. Results are
computed when the voting phase ends
([ADR 0020](./0020-decide-phase-transitions-with-a-selection-pipeline-over-aggregated-facts.md)).
Reading an image is slow work.

This ADR covers how an imported ballot is stored and counted. It does not
cover proxy voting, or ballots that Common did not print.

## Decision

- A **batch** is what Common printed (ADR 0025). An **import** is what came
  back in one sitting: `decision_external_ballot_imports`, one row per "Add
  paper ballots" action. A **scan** is one image of one sheet:
  `decision_external_ballot_scans`, one row per photo or PDF page. The same
  sheet photographed twice is two scans.
- An import has no status column: its state is the count of its scans by
  status. It has no kind column until a second kind of ballot is imported.
- The scan stores the reading as data: the sheet number with the confidence of
  each digit, the fill of each circle, the QR payload and the problems found.
  It stores the admin's corrections apart from the reading.
- A counted scan becomes a row in `decisions_vote_submissions`, with its
  proposals in `decisions_vote_proposals`, so every tally counts it with no
  further change.
- `submitted_by_profile_id` stays **the voter**. It becomes nullable, and the
  one-vote-per-voter rule becomes a partial unique index on the rows that have
  a voter. `external_ballot_scan_id` points at the scan that produced the
  vote. A check requires exactly one of the two.
- The vote row's foreign key to its scan is `ON DELETE RESTRICT`: a counted
  vote must not silently lose the scan it came from.
- `source` (`web`, `sms`, `paper`) says how the vote reached Common, and
  `cast_by_profile_id` says who entered it when that was not the voter: the
  admin who counted a paper ballot. Together they leave room for proxy voting
  without deciding it.
- The admin confirms every sheet. Common reads and proposes; it never counts
  a sheet on its own.
- A ballot number counts once per decision: a partial unique index on counted
  scans makes the first copy win, and a later copy reads as a duplicate.
- A sheet is read against the snapshot of its batch, and counted only while
  the batch's phase is the current phase.
- Reading runs in a workflow
  ([ADR 0015](./0015-run-background-work-as-typed-events-handled-by-workflows.md)),
  never in the request. The reader is pure code shared by the printer's
  geometry, so the two cannot drift apart.
- Scan images are kept for the life of the decision, for audit.
- Migrations change the schema only. A backfill that a change needs is
  described in the pull request and decided apart.

## Consequences

- Results, selection and vote counts include paper ballots with no change to
  their queries.
- A reader that looks up one voter's vote must skip rows without a voter:
  turnout, a voter's own ballot, and the vote receipt.
- A paper ballot counts toward the totals but not toward turnout, which
  counts voters with a profile.
- Paper ballots must be counted before the voting phase ends; a ballot counted
  later is not in the stored result.
- Votes cast by text message before `source` existed read as `web`.
- An import or a scan whose vote is counted cannot be deleted without first
  deleting the vote.
- Rejected: a separate table for paper votes. Every tally would need a union,
  and a missed one undercounts silently.
- Rejected: a placeholder profile for paper votes. It breaks the one vote per
  voter rule and makes "the voter" mean two things.
- Rejected: count a confident reading without the admin. A misread mark is a
  wrong vote that no one sees.
