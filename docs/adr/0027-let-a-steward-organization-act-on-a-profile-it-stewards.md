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
the members of another. Each row is an accepted steward. The table has no
status or role column.

- Today the steward is always an organization's profile, and only projects
  have steward rows.
- A caller's effective roles on a stewarded profile are the union of:
  - their direct `profile_users` roles and direct permissions on it
    ([0024](./0024-grant-permissions-to-a-profile-member-directly.md)), and
  - their roles in each steward organization (`organization_users`).
- Code still checks bits with `checkPermission`, never role names.
- Nothing is copied into `profile_users`. An organization membership change
  applies at once, through the `orgUser` cache and its invalidation.
- To give a role different bits on one stewarded profile, we will use a
  per-profile override row (0021).
- The creator of a project gets no `profile_users` row. Creating a project
  needs `profile: CREATE` in the steward organization.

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
- When the last steward row of a profile is deleted, the profile has no
  steward. Only a direct member can then act on it. The rule for this case is
  open.
- There are two sources of roles to reason about for one profile.
