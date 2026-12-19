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
