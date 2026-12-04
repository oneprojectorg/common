# 0025. Record each paper ballot print as a batch of numbered sheets

Date: 2026-12-03

## Status

Accepted

## Context

Today a voter casts a ballot on the web or by text message. Common stores a
ballot only after a voter casts it, and reads the proposals again each time
it shows the ballot. Common has no paper ballot.

An admin who runs an in-person vote needs to print one sheet per voter. A
voter returns the sheet later, and the proposals can change in that time.
Common must know which proposals a sheet shows, and must count a sheet one
time.

This ADR adds a record of each print and a number on each sheet. It does not
change a ballot cast on the web or by text message. How Common reads and
counts a returned sheet is a later decision.

## Decision

- A **batch** is one print of one or more sheets. `decision_ballot_batches`
  holds one row for each batch, with the first and the last sheet number. A
  sheet has no row of its own.
- A sheet number is unique inside one decision and is never used again.
  `decision_process_instances.next_ballot_sheet_number` is the counter. The
  create operation advances it under the lock on the decision row.
- The batch stores a snapshot of what the sheets show: the proposals with
  their short codes, titles and costs, and the ballot rules. A count reads a
  sheet against the snapshot of its batch.
- The batch stores the phase, the category, the language, and the profile
  that printed it as a foreign key.
- An admin can print only after the selection into the voting phase is
  confirmed.
- The browser prints the sheets. Common generates and stores no file.
- A batch is printed one time. An admin can void a batch, and a count does
  not accept a sheet from a voided batch.
- The QR code on a sheet is a link to the decision. The printed sheet number
  is the only identity of a sheet.

## Consequences

- A sheet stays readable after its proposals change.
- A print that fails at the printer uses its sheet numbers. The admin voids
  the batch and prints a new one, so the numbers have gaps.
- Two copies of one sheet have the same number. A count must accept the
  first copy only.
- A count must read the printed number, because the QR code does not hold
  it.
- A browser can scale a page. The corner marks on the sheet let a reader
  correct the scale.
- Rejected: one row for each sheet. A print of 500 sheets writes 500 rows
  that hold the same data.
- Rejected: generate a PDF file in a background job. It adds a job, a stored
  file and a library that must shape Arabic and Bengali text. The browser
  does that already.
- Rejected: a signed QR code that holds the sheet number. It needs a secret,
  and the sheet then cannot carry a link for the voter.
- Rejected: read the current proposals when a sheet is counted. An edit
  after the print changes what a filled circle means.
