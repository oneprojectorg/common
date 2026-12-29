# Paper ballot import

How Common reads and counts the paper ballots it printed. This page is for
engineers working on the feature. The decisions behind it are in
[ADR 0025](./adr/0025-record-external-ballots-as-batches.md) (printed
batches) and
[ADR 0027](./adr/0027-count-an-imported-external-ballot-as-a-vote-without-a-voter.md)
(imports, scans, and the vote without a voter). In code the feature is
called "external ballots"; user-facing copy says "paper ballots" and
"photos".

The feature sits behind the `paper-ballots` PostHog flag. It is on for a
voting phase whose rules set `voting.externalBallots: true`, and only a
decision admin sees it.

## Entities

- **Batch** (`decision_external_ballot_batches`, ADR 0025): one print run.
  It holds a range of sheet numbers, the locale, the phase it was printed
  for, and a snapshot of the ballot: the proposals in row order, whether it
  is ranked, the rank count and the budgets. A sheet is always read against
  its batch's snapshot, never against the current proposals.
- **Import** (`decision_external_ballot_imports`): one "Add paper ballots"
  action. It records who uploaded it, how many files, and `finished_at` once
  the workflow is done. It has no status: its state is the count of its scans
  by status. An import is *open* while any of its scans is not terminal
  (`counted`, `not_counted`, `removed`), and the Add button reopens it.
- **Scan** (`decision_external_ballot_scans`): one image of one sheet, either
  a photo or one page of a PDF. It stores the sheet number, the batch it
  matched, the reader's output (`reading`), the admin's corrections (`review`,
  kept apart from the reading), the straightened image and, once counted,
  the vote it produced. The same sheet photographed twice makes two scans.

A counted scan becomes a row in `decisions_vote_submissions` with these
values:

- `submitted_by_profile_id`: null, because there is no voter
- `external_ballot_scan_id`: the scan
- `cast_by_profile_id`: the admin who pressed Count
- `source`: `'paper'`

Its choices go into `decisions_vote_proposals` like any other vote. Every
tally (results, selection and vote counts) counts it with no change.
Turnout does not count it, because turnout counts voters with a profile.

## Flow

1. The admin presses **Add paper ballots**, in the decision action bar or in
   the **Paper ballots** tab. They take one photo with the camera, or choose
   photos or a scanner's PDF.
2. The browser generates the import id. It asks
   `signExternalBallotUploadUrls` for one signed upload URL per file, under
   `decisions/<instanceId>/ballot-scans/<importId>/`, and uploads each file
   straight to storage.
3. `createExternalBallotImport` records the import and one `pending` scan per
   file. After the commit it sends `decision/external-ballot-import-created`.
   Photos added to an open import go through the same call with the same id.
4. The Inngest function `readExternalBallotImport` reads every scan (see
   Workflow below). After each scan it broadcasts
   `Channels.decisionExternalBallotScans(instanceId)`, so the open list
   refetches.
5. The admin reviews, in the list or the side panel, each sheet that needs
   it. They can:
   - correct the sheet number, category or choices
     (`reviewExternalBallotScan`);
   - set a sheet aside with a reason (`setExternalBallotScanAside`, undone by
     `restoreExternalBallotScan`);
   - remove a duplicate from the upload (`removeExternalBallotScan`). The row
     stays, with status `removed`, for audit.
6. **Count N ballots** calls `countExternalBallotScans` with every `ready`
   scan. Each scan gets its own transaction under the decision's lock, so one
   refused sheet does not hold back the rest. The result lists the counted
   ids and a reason for each of the others. No `voteSubmitted` event is sent,
   because a paper vote has no voter to notify.

Common never counts a sheet on its own: the admin confirms every sheet.

## Statuses

| Status | Set by | Meaning |
| --- | --- | --- |
| `pending` | `createExternalBallotImport` | Uploaded, not yet picked up |
| `reading` | workflow, before the read | Being read |
| `ready` | reading or review | Read cleanly against its batch, so it can be counted |
| `needs_review` | reading or review | See the list below the table |
| `failed` | workflow, after the last retry | The file could not be read. Shown under Needs review as "We couldn't read this photo" |
| `duplicate` | reading, review or a count | Another scan with this number is counted |
| `not_counted` | admin | Set aside with a reason: blank, marks can't be read, not a ballot, wrong sheet, or other |
| `removed` | admin | A duplicate taken out of the upload |
| `counted` | `countExternalBallotScans` | A vote row exists for it |

A scan needs review when any of these holds:

- the sheet number is unread, or no batch holds it;
- the reader reported an issue: a QR code from another decision, an
  ambiguous or stray mark, too many choices, a rank conflict, or over budget;
- the category does not match the batch.

`ready`, `needs_review` and `duplicate` are derived again
(`deriveExternalBallotScanStatus`) each time the reading or the review
changes. Counting a scan turns every other `ready` or `needs_review` scan with
the same number into `duplicate`. A `needs_review` scan can be counted once
the admin has reviewed it. A partial unique index on
`(process_instance_id, ballot_number) WHERE status = 'counted'` makes the
first copy win, even under a race.

## Count refusals

`countExternalBallotScans` refuses a scan with one of these codes
(`EXTERNAL_BALLOT_COUNT_REFUSALS`), which the client translates:

- `ballots_unavailable`: the decision takes no paper ballots or no votes now.
  It is not published, the phase has no external ballots, or the selection
  is unconfirmed.
- `not_found`: the decision has no such scan.
- `already_counted`: the scan is counted already.
- `duplicate`: another scan with the same number is counted.
- `not_countable`: the scan is neither `ready` nor a reviewed `needs_review`.
- `no_batch`: the number is unread, or no batch of the decision holds it.
- `phase_closed`: the batch was printed for a phase that is no longer current.
- `rules_changed`: the phase is ranked and the batch was not, or the reverse.
- `invalid_selection`: the ballot is blank or over-voted, names an unknown
  proposal, or uses a rank twice. These are checked with the validators web
  voting uses.
- `over_budget`: the choices cost more than the voter budget.
- `failed`: something unexpected went wrong. The scan is unchanged and the
  error is logged.

## Reader

`@op/ballot-reader` (`packages/ballot-reader`) is pure TypeScript, built on
OpenCV (WASM) and `jsqr`. It uses no database and no Node-only API. For each
image it does this:

1. Finds the four corner squares and warps the image to the 816x1056 printed
   page. This one step corrects scale, rotation, skew and phone perspective.
2. Uses the QR code to settle which way up the page is, and checks that the
   code holds this decision's URL.
3. Reads the six MICR digits by matching templates rendered from the print
   font. A digit below 0.5 confidence makes the number "uncertain".
4. Looks up the batch by number, which gives the layout from its snapshot.
5. Measures the share of dark pixels inside each printed ring:
   - above 0.45: filled;
   - below 0.15: empty;
   - in between: ambiguous;
   - an empty circle with a light mark (above 0.12 on a looser measure): a
     stray mark.
6. Checks the snapshot's rules and adds issues: the number of choices
   allowed, one choice per row and per column on a ranked ballot, and the
   voter budget.

The geometry comes from `@op/types/externalBallotSheet`, which the print code
also uses, so the reader and the printer cannot drift apart.

To regenerate the reader's assets, run these in `packages/ballot-reader`:

- `pnpm templates` renders the MICR digit templates from the font.
- `pnpm fixtures` renders the app's real `BallotSheet` with Playwright for
  each sheet in `test/fixtureSpecs.ts`, fills circles, and degrades the
  images to mimic scanners and phones. If Chromium is not where Playwright
  downloads it, set `CHROMIUM_PATH`. In the cloud container Chromium is under
  `/opt/pw-browsers/`.

## Workflow

The workflow is in
`services/workflows/src/functions/modules/decisions/readExternalBallotImport.ts`
and runs on `decision/external-ballot-import-created` (ADR 0015). It allows
two runs at a time per decision (`event.data.processInstanceId`), so one large
upload does not hold up other decisions, and it retries each step three
times. Its steps:

1. `load-batches`: loads the decision's batches and its QR URL, once per run.
2. `prepare:<scanId>`, once per file: downloads the file.
   - An image is turned upright from its EXIF orientation, downscaled to at
     most 1700 px on the long edge, and stored as PNG.
   - A PDF is rasterized with `mupdf`, and one scan row is added for each
     further page, up to 200 pages per PDF
     (`MAX_EXTERNAL_BALLOT_SCAN_PAGES`). The insert is idempotent: it is
     unique on storage path and page.
3. `read:<scanId>`, once per page: runs the reader, stores the straightened
   PNG, records the reading (`recordExternalBallotReading` derives the
   status), removes the prepared image, and broadcasts.
4. `finish`: sets `finished_at`, sends `paper_ballot_scan_read`, and flushes
   analytics.

When a step still throws after its retries, its scan turns `failed` and the
run goes on. The function's failure handler fails every scan still `pending`
or `reading`. Steps pass each other storage paths, never pixels, because
Inngest stores step output. The 200-page cap keeps one PDF under about 1,000
steps: two per page, plus the load, finish and failure steps. Each step is a
separate invocation of `apps/api/app/api/v1/workflows`, which sets
`maxDuration = 120`.

## Limits

- File types: JPEG, PNG, WebP and PDF. Safari converts iPhone HEIC photos to
  JPEG when the input accepts only these types. Other browsers may reject a
  HEIC file, and the dialog reports it as not added.
- Size: at most 25 MB per file, checked against the declared size before
  signing. The storage bucket's limit is the hard cap.
- Files per call: at most 100 per sign or create call. The client sends a
  larger selection in chunks into the same import.
- Pages: at most 200 per PDF.

## Counting window

Count paper ballots before the voting phase ends. Results are computed and
stored at the transition (ADR 0020), and a count is refused once the batch's
phase is no longer current, so a sheet counted late never reaches the stored
result. The upload dialog and the Paper ballots tab show a warning when the
phase ends within 24 hours and sheets are still uncounted. Nothing holds the
automatic transition while sheets are pending; holding it is a later change.

## Images

Files are stored in the assets bucket under
`decisions/<instanceId>/ballot-scans/<importId>/`:

- the original upload;
- `<file>.rectified.png`, or `<file>.page-N.rectified.png` for a PDF page,
  for review. The review dialog shows it through a signed URL.

The prepared image is deleted after its read. Images are kept for the life of
the decision, for audit (ADR 0027). Deleting a decision deletes its scan rows
but does not yet remove these files from storage.

## Realtime

Every writer registers or publishes
`Channels.decisionExternalBallotScans(instanceId)` (ADR 0014). These queries
register it, so other admins' screens refetch when a sheet is read or
counted:

- the scan list, the counts, the open import and a single scan;
- the batch list, for "X of Y counted";
- `listSelectionCandidates`, for vote counts.

## PostHog events

The server sends these in `waitUntil` after the write
(`packages/analytics/src/utils.ts`):

| Event | Properties |
| --- | --- |
| `paper_ballot_import_created` | decision properties, `import_id`, `file_count`, `source` (`camera` or `library`) |
| `paper_ballot_scan_read` | decision properties, `import_id`, `scan_count`, `ready_count`, `needs_review_count`, `duplicate_count`, `failed_count`. Sent by the workflow's `finish` step |
| `paper_ballot_scan_counted` | decision properties, `scan_count`, `reviewed_count` |
| `paper_ballot_scan_set_aside` | decision properties, `reason` |
| `paper_ballot_scan_reviewed` | decision properties |

The client sends these
(`apps/app/src/components/decisions/PaperBallot/paperBallotAnalytics.ts`):

| Event | Properties |
| --- | --- |
| `paper_ballot_add_dialog_opened` | decision properties, `mode` (`single` or `bulk`) |
| `paper_ballot_review_opened` | decision properties, `scan_id`, `status` |

## Out of scope

- Voiding unused sheets. ADR 0025 still holds: a batch cannot be voided yet.
- Printing a batch again. That belongs to printing, not to import.
- Proxy voting. The vote row's `cast_by_profile_id` and `source` columns are
  ready for it: a proxy vote would set the voter, record the proxy holder as
  `cast_by_profile_id`, and add a new `source` value.
- Importing ballots that Common did not print. The import table would then
  gain a `kind` column.
- Reading in the browser. The reader has no Node-only dependency, so it could
  run there later.
