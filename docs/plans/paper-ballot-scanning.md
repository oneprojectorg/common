# Plan: scan returned paper ballots

Status: draft for review, 2026-12-22. Not committed to a branch yet.

## 1. What exists today

Printing is done (ADR 0025, `apps/app/src/components/decisions/PaperBallot/`):

- A **batch** row (`decision_external_ballot_batches`) per print run: phase, category,
  locale, first/last ballot number, and a **snapshot** of the proposals and rules the
  sheets show (`@op/types/externalBallotBatch`).
- Each sheet carries the machine-readable features the reader will use:
  - four black **registration squares** (16 px, inset 24 px) in the page corners,
  - the **sheet number** in E-13B (MICR) digits, six cells at 8 digits/inch, bottom
    inline-end, left-to-right even on RTL sheets,
  - a **QR code** (top inline-end) that holds the decision URL, not the sheet number,
  - fill **circles** at positions fully determined by `ballotSheetGeometry.ts` once you
    know the row count, the rank count, and whether the voter-budget rule line is present.
- `getBallotSheetCircleCenter()` etc. already compute every circle centre in CSS px on
  the 816x1056 US-Letter canvas. The geometry is inline-relative, so an RTL sheet is the
  mirror image; the batch's `locale` says which.
- ADR 0025 defers "how Common reads and counts a returned ballot". That is this work.

Constraints found in the code that shape the design:

| Constraint | Where | Effect |
| --- | --- | --- |
| A vote row needs `submittedByProfileId NOT NULL`, unique per instance+profile | `decisions_vote_submissions` | A paper vote has no profile; the column has to become nullable with a partial unique index, or paper votes cannot enter the same table |
| Results and selection read `decisions_vote_submissions` joined to `decisions_vote_proposals` | `aggregateProposalMetrics`, `getResults`, `processResults`, `listProposals` | Putting paper votes in the same table means every tally counts them with no further change |
| Readers that assume a voter profile | `getVotingProgress.getVoterProfileIds`, `getVoterBallot`, `sendVoteSubmittedNotification`, SMS `smsBallot` | Must filter `submittedByProfileId IS NOT NULL` or skip paper rows |
| Phase transition computes and stores the result at the moment of transition (ADR 0020) | `advancePhase`, `processTransitions` cron | Paper ballots must be scanned and accepted **before** the voting phase transitions, or they do not count |
| Background work runs on Inngest from a typed event (ADR 0015) | `@op/events`, `services/workflows` | Image processing runs in a workflow function, not in the request |
| Uploads go to Supabase storage by signed URL | `signStorageUploadUrl`, `uploadPostAttachment` | Reuse for scan images |
| Realtime invalidates queries, carries no data (ADR 0014) | `Channels.decisionExternalBallotBatches` | Add a channel for scan results |

## 2. Product flow (to confirm against the prototype)

Admin, on the **Paper ballots** tab (feature flag `paper-ballots`, voting phase with
`rules.voting.externalBallots: true`):

1. Presses **Add paper ballots** (beside "Print new ballots" in the tab header; the
   prototype shows the placement).
2. Dialog: pick files (JPEG/PNG/WebP photos or a multi-page PDF from a scanner with a
   document feeder; multi-select; `capture` on mobile). Client uploads to storage by signed
   URL and then calls one mutation with the storage paths. Dialog closes; a toast says
   "Reading N pages".
3. The tab gains a **Scanned ballots** section: counters (accepted, needs review,
   rejected, duplicate, unreadable) that update live, and a list of sheets with status.
4. **Needs review** rows open a review dialog: the straightened sheet image with the
   detected marks drawn over each circle; the admin toggles circles, sees the rule check
   (over-vote, two ranks in one column, over budget), and presses Accept or Reject.
   Clean sheets are accepted automatically; the admin can still open them.
5. Accepting writes one vote submission; the results and selection pipeline count it like
   any other vote.

Rules:

- A sheet is counted once: a second scan of the same sheet number is **duplicate**.
- A sheet is read against the **snapshot of its batch**, not the current proposals.
- A sheet can be accepted only while the decision is published and the batch's phase is
  the current phase (same gate as issuing; `getExternalBallotRules`).
- An invalid ballot (over-vote, two circles in one rank column, over voter budget) can be
  re-read by the admin but not accepted as invalid; the admin rejects it.
- A blank sheet is **blank**: recorded, not counted, no review needed.

Open product questions (recommendation in bold):

- Auto-accept clean reads, or always ask the admin? **Auto-accept, with the list and the
  image kept for audit; review only ambiguous reads.**
- Counting after polls close. The phase end date is auto-advanced by the cron. **Document
  that paper ballots must be scanned before the phase ends; a later change can hold the
  transition while scans are pending.** Needs a product call.
- Image retention: **keep the scan images for the life of the decision**; delete with
  the decision (cascade + storage cleanup, as `deleteStorageObject` does elsewhere).

## 3. Architecture

### 3.1 Data

New table `decision_external_ballot_returns`, one row per **page read**:

| Column | Notes |
| --- | --- |
| `id`, timestamps | `autoId`, `timestamps` helpers |
| `process_instance_id` FK cascade | |
| `batch_id` FK -> batches, nullable | null until the sheet number is read and matched |
| `ballot_number` int, nullable | read from the MICR line |
| `upload_id` uuid | groups the pages of one "Add paper ballots" action |
| `storage_path` text | original file; for a PDF, `page_index` too |
| `page_index` int | 0 for images |
| `status` text + check | `pending`, `needs_review`, `accepted`, `rejected`, `blank`, `duplicate`, `unreadable`, `failed` |
| `reading` jsonb | `ExternalBallotReading` (below): per-circle fill ratio and class, sheet number confidence, orientation, QR payload, homography quality, rule violations |
| `rectified_storage_path` text, nullable | straightened 816x1056 PNG for the review dialog |
| `vote_submission_id` FK -> vote submissions, nullable, unique | set on accept |
| `uploaded_by_profile_id`, `reviewed_by_profile_id` FKs nullable | |
| `reviewed_at` | |

Indexes: `(process_instance_id, id)`; partial unique `(process_instance_id, ballot_number)
WHERE status = 'accepted'` (first copy wins, ADR 0025); `(upload_id)`.

`decisions_vote_submissions`: make `submitted_by_profile_id` nullable; replace the unique
with a partial unique `WHERE submitted_by_profile_id IS NOT NULL`; add
`external_ballot_return_id` FK nullable unique; check constraint that exactly one of the
two is set. `VoteData.submissionMetadata` gains `{ channel: 'paper', ballotNumber }`.

Migration: `pnpm w:db generate`. Relations in `services/db/relations.ts` (v2 API only).

### 3.2 Shared geometry

Move `ballotSheetGeometry.ts` and `ballotSheetNumber.ts` out of `apps/app` into
`@op/types` as `@op/types/externalBallotSheet` (zero-dependency package already shared by
`@op/db`, app and common). The app files become re-exports so the print code does not
churn. The reader and the printer then cannot drift apart.

Add to the geometry what the reader needs and the printer already implies: the MICR digit
cell boxes, the QR box, the registration-mark boxes, and a `getBallotSheetLayout(snapshot,
direction)` that returns every circle centre, row and rank in page coordinates for a given
batch snapshot and text direction.

### 3.3 Reader package `@op/ballot-reader` (`packages/ballot-reader`)

Pure TypeScript, no database, no Node-only API, so it runs in a workflow today and in a
browser later. Input: an RGBA bitmap `{ width, height, data }` plus the list of candidate
layouts. Output: `ExternalBallotReading`.

Pipeline, with OpenCV (`@techstark/opencv-js`, WASM build, works in Node 24 and browsers):

1. Grey, adaptive threshold, `findContours`; keep square blobs near the four corners with
   the right size ratio. Four found -> `getPerspectiveTransform` + `warpPerspective` to the
   816x1056 canvas. This corrects scale, rotation, skew and phone-camera perspective in one
   step. Fewer than four -> `unreadable` with reason.
2. Orientation: four identical squares leave a 180° ambiguity. Resolve it by where the QR
   finder patterns are found (`jsqr`, pure JS): QR at top -> upright. Also decode the QR
   and check the URL matches the decision; mismatch -> `unreadable: wrong_decision`.
3. Direction: QR at the inline-end means the sheet is LTR if the QR is at the right. Use it
   to pick the mirrored layout; cross-check with the batch locale once the number is read.
4. Sheet number: crop the six MICR cells at known positions; match each against ten digit
   templates pre-rendered from `GnuMICR.ttf` (`matchTemplate`, normalized correlation).
   Store the per-digit score; low margin -> `needs_review` with the number editable.
   No OCR engine needed; the font and cell positions are ours.
5. Look up the batch by number (caller supplies `batches`, the reader stays pure): gives
   the snapshot, so the row count, rank count, budget-rule line and direction are known,
   and the full circle layout follows.
6. Circles: for each centre, measure the dark-pixel ratio inside the circle minus the ring
   (the printed outline). Thresholds: `> 0.45` filled, `< 0.15` empty, between ->
   ambiguous. Also detect stray marks (a cross or a tick that does not fill) by a second,
   looser measure; ambiguous -> `needs_review`.
7. Rules from the snapshot: unranked -> at most `rankCount` filled; ranked -> at most one
   per row and one per column; budget -> sum of snapshot costs <= `voterBudget`. A
   violation makes the reading `invalid` (admin may correct and re-check, or reject).
8. Return the reading plus the rectified bitmap for storage.

Tests: a fixture generator renders `BallotSheet` with Playwright (already installed in the
container and in `tests/e2e`) for several snapshots (unranked, ranked with 3 and 8 ranks,
RTL Arabic, with and without the budget line), programmatically fills circles, then warps,
rotates, blurs and shades the PNG to mimic scanner and phone captures. Unit tests assert
the number, the marks and the status for each fixture. Keep fixtures small and committed.

### 3.4 Services (`packages/common/src/services/decision/externalBallotReturns/`)

Same shape as `externalBallotBatches/`: `schemas.ts`, `errors.ts`, auth via
`assertExternalBallotBatchAccess` (decision admin), one file per operation:

- `signExternalBallotUploadUrls({ processInstanceId, files })` -> signed URLs under
  `decisions/<instanceId>/ballot-scans/<uploadId>/`.
- `createExternalBallotUpload({ processInstanceId, uploadId, files })` -> inserts one
  `pending` return row per file (PDF page rows are added by the workflow once the page
  count is known), then sends `Events.externalBallotScanUploaded` after commit.
- `listExternalBallotReturns` (paginated, `{ items, next }`, filter by status),
  `getExternalBallotReturn` (with a signed URL for the rectified image),
  `getExternalBallotReturnCounts`.
- `recordExternalBallotReading` (called by the workflow): writes the reading, sets the
  status, and when the reading is clean calls `acceptExternalBallotReturn`.
- `acceptExternalBallotReturn({ returnId, marks? })`: under `lockProcessInstanceOrThrow`,
  re-checks `getExternalBallotRules`, batch phase == current phase, duplicate, validates
  marks against the snapshot with the same validators web voting uses
  (`validateVoteSelection`, `validateVoteBudget`), then inserts the submission and its
  proposal rows in one transaction, sets `accepted` and `vote_submission_id`.
- `rejectExternalBallotReturn`, `reviewExternalBallotReturn` (save corrected marks and
  re-run the rule check).
- Every writer broadcasts `Channels.decisionExternalBallotReturns(instanceId)` after
  commit; the client invalidates the list, the counts and the vote totals.

Routers in `services/api/src/routers/decision/externalBallotReturns/`, encoders in
`services/api/src/encoders/`, integration tests next to each router as the batch routers
have. Thin routers (ADR 0011).

### 3.5 Workflow (`services/workflows/src/functions/modules/decisions/readExternalBallotScan.ts`)

Event `externalBallotScanUploaded { processInstanceId, uploadId, returnIds }`.
`concurrency: { key: processInstanceId, limit: 2 }`. Steps, each safe to repeat:

1. `step.run('inspect')`: download each file; a PDF is rasterized page by page (`mupdf`
   WASM, AGPL like this repo, no native canvas; or `pdfjs-dist` + `@napi-rs/canvas`), an
   image is decoded with `sharp` (EXIF rotation, downscale to ~1700 px wide). Insert the
   extra page rows for PDFs.
2. One `step.run('read-page', returnId)` per page: run the reader with the decision's
   batches, store the rectified PNG, call `recordExternalBallotReading`, broadcast.
3. `flushAnalytics()` before return. `logger` from `@op/logging`; never log the image or a
   person.

The route `apps/api/app/api/v1/workflows/route.ts` serves Inngest on Vercel; one page per
step keeps each invocation well under the function limit. OpenCV WASM loads once per
warm function.

### 3.6 UI (`apps/app/src/components/decisions/PaperBallot/`)

- `AddPaperBallotsAction` + `AddPaperBallotsDialog`: file picker, per-file progress,
  signed-URL upload, create mutation, toast.
- `ScannedBallots`: counters (`aria-live="polite"`), filter tabs by status, list rows with
  sheet number, status badge, reason, time; infinite scroll like `PrintedBallotBatches`.
- `ReviewBallotDialog`: rectified image with an SVG overlay drawn from the shared geometry;
  each circle is a real toggle `Button` with an accessible name ("Row 3, 1st choice");
  rule-check messages live; Accept and Reject.
- Hook the invalidation to the new realtime channel.
- `@op/sense` components only; design tokens; logical properties; `<bdi>` on proposal
  titles; strings in the `paperBallot` namespace in all eight dictionaries.
- PostHog events (server, in `waitUntil`): `paper_ballots_uploaded { process_instance_id,
  file_count }`, `paper_ballot_read { status, confidence }`, `paper_ballot_accepted
  { reviewed: bool }`, `paper_ballot_rejected`. Client: `paper_ballot_review_opened`.

### 3.7 ADR 0027

"Count a returned external ballot as a vote submission without a voter profile". Records:
one row per returned page; the reading stored as data, the vote stored in the existing
table; first copy wins; accept gated on the batch's phase being current; reader is pure
and shared; images kept for audit. Index line in `docs/adr/README.md`.

## 4. Work packages for Opus 5.5 subagents

| WP | Scope | Depends on | Parallel with |
| --- | --- | --- | --- |
| **WP0 Foundations** | ADR 0027; schema + migration; relations; geometry move to `@op/types/externalBallotSheet` + layout helpers; `@op/events` event; `packages/ballot-reader` scaffold with the `ExternalBallotReading` type; realtime channel; `paperBallot` i18n keys stub | nothing | nothing (lands first) |
| **WP1 Reader** | `@op/ballot-reader` pipeline, MICR templates, fixture generator, unit tests | WP0 | WP2, WP4 |
| **WP2 Services + API** | `externalBallotReturns/` services, routers, encoders, integration tests, analytics `track*` functions | WP0 | WP1, WP4 |
| **WP3 Workflow** | Inngest function, rasterizing, storage of rectified image, tests with `@inngest/test` | WP1, WP2 | WP4 |
| **WP4 UI** | dialogs, list, review overlay, i18n in 8 locales, client analytics, a11y check in Storybook/axe | WP0 (API contract from WP2 schemas) | WP1, WP2 |
| **WP5 Integration** | end-to-end test: render sheet -> fill -> upload -> accept -> result counts it; docs page `docs/paper-ballot-scanning.md`; PR description with the PostHog events list and the `analytics` label | WP1-4 | none |

Each agent gets: this file, the relevant ADRs (0011, 0013, 0014, 0015, 0020, 0025), the
`CLAUDE.md` files, and runs `pnpm typecheck`, `pnpm format:check`, and the package tests
before reporting. One branch, one PR, commits per work package.

## 5. Dependencies to add

| Package | Workspace | Why |
| --- | --- | --- |
| `@techstark/opencv-js` | `@op/ballot-reader` | contours, homography, warp, template match (WASM) |
| `jsqr` | `@op/ballot-reader` | QR decode and finder-pattern positions for orientation |
| `sharp` | `@op/workflows` | decode JPEG/PNG/WebP, EXIF rotate, downscale |
| `mupdf` (or `pdfjs-dist` + `@napi-rs/canvas`) | `@op/workflows` | rasterize PDF pages |

HEIC from iPhones: accept `image/jpeg,image/png,image/webp,application/pdf` on the input;
Safari converts HEIC to JPEG for such inputs. Document the limit.

## 6. Risks

- **Phone photos**: perspective and shading are the hard cases. The homography from four
  squares handles perspective; adaptive thresholding handles shading. Fixtures must cover
  both, and the review flow is the safety net.
- **Vercel function size**: OpenCV WASM is about 10 MB; fine, but keep it out of the app
  bundle (only `@op/workflows` imports it).
- **Readers that assume a profile** on a vote row: the list in section 1 must be audited
  in WP2, and the SMS notification function must skip paper rows.
- **Timing**: nothing stops the cron from transitioning a phase with scans pending. Flag
  in the UI when the phase end is within 24 h and scans are pending.
