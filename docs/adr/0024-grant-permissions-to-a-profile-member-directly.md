# 0024. Grant permissions to a profile member directly

Date: 2026-12-03

## Status

Accepted

## Context

Today every grant goes through a role. A member (`profile_users`) holds roles
(`profileUser_to_access_roles`), and a role holds one permission row per zone
(`access_role_permissions_on_access_zones`). The permission is a bitfield: an
integer in which each bit allows one action
([0021](./0021-give-every-decision-and-proposal-its-own-profile-and-grant-roles-on-it.md)).

We want to add a user to one phase of a decision and set what that user may
do there, zone by zone. Each phase already owns a profile
(`decision_process_phases.profile_id`, entity type `phase`). With roles only,
each such user needs a role of their own. That role then shows in the role
list and the role editor of the profile, where it means nothing to anyone
else.

In scope: what a grant can be made of. Where a check runs belongs to
[0013](./0013-authorize-in-the-service-layer-with-access-zones.md).

## Decision

We will also allow a grant with no role in between: a direct permission.

A direct permission is a row in `profile_user_permissions_on_access_zones`
(Drizzle: `profileUserPermissionsOnAccessZones`, relation
`profileUsers.zonePermissions`). It mirrors the role table and uses the same
words:

| Column | Meaning |
| --- | --- |
| `profile_user_id` | The member. Deleting the member deletes the row. |
| `access_zone_id` | The zone. Deleting the zone deletes the row. |
| `permission` | The bitfield, with the same bits as a role's permission row. |

A member has at most one row per zone.

A member may hold roles and direct permissions at the same time. The
effective bits on a zone are the union (bitwise OR) of the role bits and the
direct bits.

The access layer folds a member's direct rows into the member's normalized
roles as one more entry. `checkPermission` from `access-zones` therefore
evaluates them unchanged. A check reads bits, never role names (0021), so no
check changes.

Three rules hold for all code that touches a direct permission:

- **Generic below the API, specific at the API.** The table and the service
  layer accept a direct permission on a member of any profile type. A router
  exposes only procedures for a named use, such as adding a user to a phase
  or updating a phase user's permissions, each with its own service
  function. No procedure sets arbitrary bits on an arbitrary member.
- **Every write invalidates the cache.** A write of a direct permission calls
  `invalidateProfileUserAccessCache` for the member, as a role write does
  (0021).
- **A list of holders counts direct permissions.** A query that lists who
  holds a bit, such as `getProfileIdsWithDecisionPermission` for eligible
  voters and reviewers, includes members who hold the bit directly.

## Consequences

- One user gets a set of permissions on one profile with no role created for
  them, and the role list holds only roles that people share.
- A direct permission only adds. It cannot take a bit away from a role.
- A direct row is not the per-profile override row on
  `access_role_permissions_on_access_zones`. The override replaces a role's
  bits on one profile; a direct row is unioned with them.
- "Why can this person do X" now has two sources: the member's roles and the
  member's direct rows.
- A role edit does not reach direct permissions. Many members with the same
  direct permissions are a role that nobody created, and each must be edited
  alone.
- A member can exist with no role at all. Code that reads a member's roles to
  decide whether the member has access is wrong; it must read bits.
- The rule that keeps direct permissions narrow lives in the routers, not in
  the database. A new procedure can widen it, so review must ask for the
  named use.
- Invalidation stays manual. A write that skips it serves the old bits until
  the cache expires.

Not decided here:

- How a direct permission on a phase's profile feeds a check on the decision,
  for example only while the phase is current. 0021 says "A phase profile
  admits nobody". That stays true until the phase procedures land, and a
  later ADR or an amendment records the change.
- Invites by email. `profile_invites.access_role_id` is `NOT NULL`, so an
  invite still names a role.
