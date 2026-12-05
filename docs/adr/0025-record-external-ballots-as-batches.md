# 0025. Record external ballots as batches of numbered ballots

Date: 2026-12-03

## Status

Accepted

## Context

Today a voter casts a ballot on the web or by text message. Common stores a
ballot only after a voter casts it, and reads the proposals again each time
it shows the ballot.

An **external ballot** is a ballot that Common issues and a voter fills in
outside Common. Common has none today. The first form is a printed sheet:
an admin who runs an in-person vote issues one sheet per voter. Other forms
can follow.

A voter returns an external ballot later, and the proposals can change in
that time. Common must know which proposals a ballot shows, and must count
a ballot one time.

This ADR adds a record of each issue and a number on each external ballot.
It does not change a ballot cast on the web or by text message. How Common
reads and counts a returned ballot is a later decision.

## Decision

- A **batch** is one issue of one or more external ballots.
  `decision_external_ballot_batches` holds one row for each batch, with the
  first and the last ballot number. A ballot has no row of its own.
- A ballot number is unique inside one decision and is never used again. A
  new batch starts at the number after the last number of the newest batch.
  The create operation reads that number under the lock on the decision row.
- The batch stores a snapshot of what its ballots show: the proposals with
  their short codes, titles and costs, and the ballot rules. A count reads a
  ballot against the snapshot of its batch.
- The batch stores the phase, the category, the language, and the profile
  that issued it as a foreign key.
- An admin can issue ballots only after the selection into the voting phase
  is confirmed.
- A batch is issued one time. Common cannot void a batch yet.
- The number on a ballot is its only identity.
- For the printed form, the browser prints the ballots and Common generates
  and stores no file. The QR code on a sheet is a link to the decision.

## Consequences

- An external ballot stays readable after its proposals change.
- An issue that fails, such as a paper jam, uses its ballot numbers. The
  admin issues a new batch, so the numbers have gaps. Until Common can void
  a batch, a count accepts the ballots of the failed one.
- Common stores no counter. A delete of a batch row lets a later batch use
  its numbers again, so Common must keep each batch row.
- Two copies of one ballot have the same number. A count must accept the
  first copy only.
- A count must read the number from the ballot, because the QR code does not
  hold it.
- A browser can scale a page. The corner marks on a printed sheet let a
  reader correct the scale.
- A second form of external ballot can use the same table. The table has no
  column for the form until a second form exists.
- Rejected: one row for each ballot. An issue of 500 ballots writes 500 rows
  that hold the same data.
- Rejected: generate a PDF file in a background job. It adds a job, a stored
  file and a library that must shape Arabic and Bengali text. The browser
  does that already.
- Rejected: a signed QR code that holds the ballot number. It needs a
  secret, and the sheet then cannot carry a link for the voter.
- Rejected: read the current proposals when a ballot is counted. An edit
  after the issue changes what a filled circle means.
