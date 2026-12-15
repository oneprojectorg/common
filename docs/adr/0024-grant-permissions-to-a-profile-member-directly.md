# 0024. Grant permissions to a profile member directly

Date: 2026-12-03

## Status

Accepted

## Context

Every grant goes through a role
([0021](./0021-give-every-decision-and-proposal-its-own-profile-and-grant-roles-on-it.md)).
We want to add a user to one phase of a decision and set what that user may
do there. With roles only, each such user needs a role of their own.

## Decision

We will also allow a grant with no role: a direct permission. It is a row in
`profile_user_permissions_on_access_zones`, one bitfield per member and zone,
with the same bits as a role's permission row.

- A member may hold roles and direct permissions together. The effective bits
  on a zone are the union of both.
- The table and the service layer accept a direct permission on a member of
  any profile type. A router exposes only procedures for a named use, such as
  adding a user to a phase.
- A write of a direct permission invalidates the member's access cache, as a
  role write does.
- A query that lists who holds a bit counts direct permissions.

## Consequences

- A direct permission only adds. It cannot take a bit away from a role.
- It is not the per-profile override row of 0021. The override replaces a
  role's bits; a direct permission is unioned with them.
- A member can exist with no role, so code must read bits, never roles.
- A role edit does not reach direct permissions. Each is edited alone.
- How a direct permission on a phase's profile feeds a check on the decision
  is not decided here.
