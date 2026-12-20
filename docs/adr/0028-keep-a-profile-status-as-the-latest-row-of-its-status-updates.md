# 0028. Keep a profile's status as the latest row of its status updates

Date: 2026-12-19

## Status

Accepted

## Context

A project moves through statuses: not started, in progress, complete,
dropped. The page shows the current status and when it was set, the list
filters by status, and the updates feed shows which update moved the project.
Later, other profile types can have a status, each with its own set of
values. We must decide where the current status and its history live.

## Decision

We will record each status change as a row of `profile_status_updates`:
`profile_id`, `status`, an optional `post_id` (the update that announced the
change), `created_by_profile_id`, and the timestamps.

- Rows are inserted, never edited. The rows are the history.
- The current status is the latest row, ordered by `created_at` and then
  `id`. An index on (`profile_id`, `created_at` desc, `id` desc) serves this
  read.
- A read gets the status in SQL, with a correlated subquery, so a filter and
  a cursor page run in the database. A profile with no row has the default
  status of its type: for a project, `not_started`.
- `status` is text. The permitted values of each profile type live in code,
  and the service that writes a row checks them. A new value needs no
  migration.
- A change to the current status writes a row. A change to the same status
  writes nothing.
- A status change and a post are separate writes. The client posts the
  update, then sets the status with the post's id. Deleting the post sets
  `post_id` to null and keeps the status.

We will not read the status from `activities`
([0023](./0023-store-notifications-behind-a-transactional-outbox.md)). A
workflow writes an activity after the domain transaction commits, so the
status would lag behind the write. An activity's object has no foreign key,
and its `snapshot` is for display. A list cannot filter or page on it.

We will not copy the current status into a column on `projects`. A copy
must change in the same transaction as each new row, and a missed write
leaves two answers. The latest-row read with its index is fast enough for a
page of projects.

## Consequences

- The history of a status is free: it is the table.
- Every project read adds two indexed subqueries, for the status and for
  the time it was set.
- A status filter cannot use an index on the status itself. It evaluates
  the subquery for each candidate project.
- A failure between the post and the status change leaves an update that
  did not move the project. The client shows the error and offers a retry.
- Another profile type adds its own values and default in code, and reuses
  the table.

## Addendum: a decision process defines the phases of its projects

Date: 2026-12-20. Provisional; we will review it in January 2027.

A process stores the ordered phases of its projects in its config JSON, as
`instanceData.config.projectPhases`: a list of `{ id, label, kind }`, 2 to 10
phases, labels of 1 to 60 characters, unique ids, and at least one phase that
is not of kind `dropped`. `kind` is `not_started`, `in_progress`, `complete`
or `dropped`.

- `status` stores the phase id. The default list in code has the ids
  `not_started`, `in_progress`, `complete` and `dropped`, each its own kind,
  so the rows written before this change stay valid. A new phase gets a short
  generated id, never one from its label, so a rename keeps the id.
- A project of a process uses the process's list; a project from scratch, or
  of a process with no list, uses the default list. One resolver gives the
  list, and every read and write of a status uses it. `archived` stays outside
  every list. A project with no row is in the first phase of its list.
- Everything that depends on meaning reads `kind`: the dot, the phase track,
  the filter across processes. The API returns each status as
  `{ id, label, kind }`; `label` is null for a phase of the default list and
  for `archived`, and the client translates those by id.
- The list filter takes phase ids (one process) or kinds (across processes),
  and resolves the kind in SQL from the process's JSON list.
- A phase that a project of the process has or had cannot be removed: the
  save fails with a conflict that carries the count. Status writers take a
  share lock on the process row, and the phase save takes an update lock, so
  a project cannot move into a phase while a save removes it.
- Reordering the list changes the first phase, so a project with no row
  moves with it.
