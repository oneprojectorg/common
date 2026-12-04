# 0025. Record each paper ballot print as a batch of numbered sheets

Date: 2026-12-03

## Status

Accepted

## Context

How a ballot works today:

- A voter casts a ballot on the web or by text message. Common has no paper
  ballot and no print view of a ballot.
- Common stores a ballot only after a voter casts it: one row in
  `decisions_vote_submissions`, and one row in `decisions_vote_proposals`
  for each chosen proposal with its rank.
- Common stores nothing about a ballot before that. Each time it shows the
  ballot, it reads the proposals of the voting phase again, in short code
  order, with their current titles and costs.
- An admin can hide a proposal or edit its cost during the voting phase.
  The next voter who opens the ballot sees the change.

This works because a voter reads the ballot and casts it in one session.
Paper separates the two. An admin who runs an in-person vote prints one
sheet per voter, and a voter returns the sheet hours or days later. The
sheet cannot change, but the proposals can. Common also has no record that
a sheet exists, so it cannot count a returned sheet one time or refuse a
copy.

What this ADR changes:

- Common stores a record of each print, with the proposals and the ballot
  rules as they were printed. This is a new table,
  `decision_ballot_batches`.
- Each sheet gets a number. This is a new counter column on
  `decision_process_instances`.
- The app gets a print view of the ballot, and the browser prints it.

What it does not change: how Common reads, stores and counts a ballot cast
on the web or by text message. How Common reads and counts a returned sheet
is a later decision.

## Decision

- A **batch** is one print of one or more sheets. We will store one row for
  each batch in `decision_ballot_batches`. A sheet has no row of its own;
  the batch stores the first and the last sheet number.
- A sheet number is unique inside one decision.
  `decision_process_instances.next_ballot_sheet_number` is the counter,
  default 1. The create operation locks the decision row with
  `lockProcessInstance`, reads the counter, writes the batch and advances
  the counter by the number of sheets. A number is never used again.
- The batch stores a snapshot of what the sheets show: the ordered
  proposals with their short codes, titles and costs, and the ballot rules.
  A count reads a sheet against the snapshot of its batch, not against the
  current proposals.
- The batch stores the phase, the category of the ballot when the phase has
  one ballot for each category, the language, and the profile that printed
  it. The profile is a foreign key and no name is copied.
- An admin can print only when the selection into the voting phase is
  confirmed. Before that, the phase has no proposals.
- The browser prints the sheets. The create operation returns the batch,
  the page draws every sheet and opens the print dialog. Common generates
  and stores no file.
- A batch is printed one time. No operation returns the sheets of a stored
  batch for a second print.
- An admin can void a batch. A void records a time and a profile on the
  batch, and a count does not accept a sheet from a voided batch.
- The code on a sheet is a link to the decision. It does not identify the
  sheet. The printed sheet number is the only identity of a sheet.

## Consequences

- A sheet stays readable for the life of the decision, because its batch
  holds the list that was printed.
- A print that fails at the printer uses its sheet numbers. The admin voids
  the batch and prints a new one, so the numbers have gaps.
- Two copies of one sheet have the same number. A count must accept the
  first copy only.
- A count must read the printed number from the sheet, or a person must
  type it, because the code does not hold it.
- A browser can scale a page, so two printers do not give identical sheets.
  The corner marks on the sheet let a reader correct the scale.
- A batch row is small for any number of sheets. The state of one sheet,
  counted or not, is derived from the count records and the batch range.
- Rejected: one row for each sheet. It gives each sheet a state, but a
  print of 500 sheets writes 500 rows that hold the same data.
- Rejected: generate a PDF file in a background job. The positions on the
  page are exact, but it adds a job, a stored file and a PDF library, and
  the library must shape Arabic and Bengali text. The browser does that
  already.
- Rejected: a signed code on each sheet that holds the sheet number. A
  reader gets the number from the code, but the code needs a secret and a
  payload for each sheet, and the sheet then cannot carry a link for the
  voter.
- Rejected: resolve the proposals when a sheet is counted. It needs no
  snapshot, but an edit after the print changes what a filled circle means.
