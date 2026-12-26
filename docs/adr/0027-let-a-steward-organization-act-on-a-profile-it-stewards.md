# 0027. Let the members of a steward organization act on a profile it stewards

Date: 2026-12-19

## Status

Accepted

## Context

An organization stewards a project. Later, many organizations will steward
one project. A member of a steward organization must act on the project with
the role they have in that organization. If the person who creates a project
becomes its owner, the project goes with that person and not with the
organization.

[0021](./0021-give-every-decision-and-proposal-its-own-profile-and-grant-roles-on-it.md)
grants roles on a profile through `profile_users`. Organization roles are on
`organization_users`, and a lookup on a profile does not see them.

## Decision

We will record a steward link in a new table, `profile_stewards`. A row
(`profile_id`, `steward_profile_id`) is an explicit grant from one profile to
the members of another. The table has no role column.

- An organization must accept before it is a steward. `accepted_at` is null
  while the link is pending. A pending link grants nothing, and no read that
  grants access or filters by steward counts it.
- A link is accepted at once when the person who adds it holds
  `profile: CREATE` in the steward organization, the same bit that creating a
  project needs. Otherwise a person with `profile: CREATE` in that
  organization accepts it later.
- A project Admin removes any link. A person with `profile: CREATE` in the
  steward organization removes that organization's link: this declines a
  pending link or leaves. A project keeps at least one accepted steward.
- A removal sets `deleted_at` and `deleted_by_profile_id` and keeps the row,
  so the project's History still shows who asked, joined and left. A removed
  link grants nothing, and only the History reads it. At most one live link
  joins a profile to a steward (a unique index where `deleted_at` is null), so
  an organization can be asked again after a removal: the new ask is a new
  row. Deleting the project or the organization still deletes its rows.
- Today the steward is always an organization's profile, and only projects
  have steward rows.
- A caller's effective roles on a stewarded profile are the union of:
  - their direct `profile_users` roles and direct permissions on it
    ([0024](./0024-grant-permissions-to-a-profile-member-directly.md)), and
  - their roles in each organization with an accepted link
    (`organization_users`).
- Code still checks bits with `checkPermission`, never role names.
- Nothing is copied into `profile_users`. An organization membership change
  applies at once, through the `orgUser` cache and its invalidation.
- To give a role different bits on one stewarded profile, we will use a
  per-profile override row (0021).
- The creator of a project gets no `profile_users` row. Creating a project
  needs `profile: CREATE` in the steward organization.
- `projects.created_by_profile_id`, `profile_stewards.created_by_profile_id`,
  `profile_stewards.accepted_by_profile_id` and
  `profile_stewards.deleted_by_profile_id` record the acting profile of the
  person who created the project, added or asked the link, accepted it, and
  removed it. They are facts for the record: they grant nothing, and no access check
  reads them.

Relation to 0021: the decision fallback through `owner_profile_id` is the
single-organization case of this rule. Decisions do not move to this table in
this change. `decision_process_instances.steward_profile_id` stays for display
only.

This is an exception to the rule that a new service gates with
`assertProfileAccess` and no organization fallback. The steward link is an
explicit row, not a fallback.

## Consequences

- Only projects read the table now. `getProjectAccessRoles` resolves the
  roles, and `assertProjectAccess` gates on them.
- The resolver is not inside `assertProfileAccess`, because it would add a
  query to every check on every profile type. A service that gates a
  stewarded profile must call the project resolver. A service that calls
  `assertProfileAccess` on a project sees direct members only.
- The resolver reads organization roles with their global bits. It does not
  yet read override rows for the stewarded profile.
- The last accepted steward of a project cannot be removed. For the same
  reason, an organization that is the only accepted steward of a project
  cannot be deleted: the delete is refused with a conflict that gives the
  number of such projects. A pending link, or a link next to another accepted
  steward, does not block the delete and cascades with it.
- An organization can be asked to steward without its consent, but the ask
  gives it nothing until a person in it accepts.
- There are two sources of roles to reason about for one profile.
