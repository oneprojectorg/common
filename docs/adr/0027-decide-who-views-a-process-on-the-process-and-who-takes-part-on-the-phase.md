# 0027. Decide who views a process on the process, and who takes part on the phase

Date: 2026-12-16

## Status

Proposed

## Context

The new process admin has replaced the old process builder for every signed-in user, and it changes how phases work. A phase is its own entity, with a row in `decision_process_phases` and a profile of its own. A user can hold direct permissions on a phase ([0024](./0024-grant-permissions-to-a-profile-member-directly.md)), so a user who may submit in one phase may not submit in the next. Admins hold process-level permissions, separate from phase permissions.

[0021](./0021-give-every-decision-and-proposal-its-own-profile-and-grant-roles-on-it.md) grants access with roles on the decision's profile. A role's bits decide who takes part, the same in every phase. A phase profile admits nobody. Public access is a grant to a sentinel user, which also reaches signed-out callers. That model cannot give different users different actions in different phases.

This ADR records the access model for processes run from the new process admin. The old builder stays only for end-to-end tests until it is deleted.

## Decision

We will decide viewing on the process and taking part on the phase.

### Admins

- A process admin is a user with either `profile: ADMIN` or `decisions: ADMIN` on the decision. Either one is enough.
- Admins manage and edit the process. They can invite other admins to it.
- Nobody else is invited to the process. Every other user is invited to a phase.

### Phase invites

- A phase invite names the actions its user may take in that phase. Two invitees of one phase can hold different actions.
- An invite counts from the moment it is sent. The user does not need to accept it first.
- A declined or revoked invite stops counting. What the user already submitted, reviewed, voted on or developed stays.
- A direct permission on a phase counts as an invite to that phase, whether or not the phase is invite-only.

### Viewing

- A process is **open** or **closed**.
- A draft process, not yet launched, is visible to its admins only.
- An open process is visible to every signed-in user. A signed-out visitor sees none.
- A closed process is visible only to its admins and to users invited to at least one of its phases.
- Admins can view the process and all its phases at any time.
- A phase has no view setting. A user who can view the process can view every phase in it, including an invite-only phase they were not invited to.
- Every user who can view the process can comment on, like and follow its proposals.

```mermaid
flowchart TD
  start([User opens a process]) --> signedIn{Signed in?}
  signedIn -- no --> login[Sent to log in]
  signedIn -- yes --> admin{Process admin?}
  admin -- yes --> view[Can view the process and every phase]
  admin -- no --> launched{Process launched?}
  launched -- no --> denied[Cannot view]
  launched -- yes --> open{Process open?}
  open -- yes --> view
  open -- no --> invited{Invited to any phase?}
  invited -- yes --> view
  invited -- no --> denied
```

### Taking part

The phase actions are submit, review, vote and develop. A phase's rules turn on one or more of them.

- A user takes part only in the current phase. A past or upcoming phase is view only.
- A phase that is not invite-only gives its actions to every user who can view the process. Role bits are not checked.
- An invite-only phase gives each invitee only the actions on their invite.
- In any phase, a direct permission can add actions for named users.
- Admins follow the same rules. To take part in an invite-only phase, an admin needs an invite to it.
- Voting still needs voter enrolment ([0008](./0008-enrol-a-voter-before-the-first-vote.md)).

New review phases start invite-only, and other new phases start open to every viewer. An admin can change this per phase. These defaults are not part of this decision.

```mermaid
flowchart TD
  start([User can view the process]) --> current{Current phase?}
  current -- no --> viewOnly[View only]
  current -- yes --> inviteOnly{Phase invite-only?}
  inviteOnly -- no --> all[The phase's actions, plus any direct permissions]
  inviteOnly -- yes --> invitedHere{Invited to this phase?}
  invitedHere -- yes --> own[The actions on the invite]
  invitedHere -- no --> viewOnly
```

For the current phase of a launched process:

| Process | Phase           | User                             | View | Take part                 |
| ------- | --------------- | -------------------------------- | ---- | ------------------------- |
| Any     | Any             | Signed out                       | No   | No                        |
| Open    | Not invite-only | Signed in, no invites            | Yes  | The phase's actions       |
| Open    | Invite-only     | Not invited to this phase        | Yes  | No                        |
| Closed  | Any             | No invite to any phase           | No   | No                        |
| Closed  | Not invite-only | Invited to another phase         | Yes  | The phase's actions       |
| Closed  | Invite-only     | Invited to another phase only    | Yes  | No                        |
| Any     | Invite-only     | Invited to this phase            | Yes  | The actions on the invite |
| Any     | Invite-only     | Admin, not invited to this phase | Yes  | No                        |

## Consequences

- A user's actions can change at each phase transition.
- Admins lose 0021's shortcut to submit or vote without the matching permission. This is intended: running a process and taking part in it are separate.
- Any signed-in user can submit, vote or develop in an open process's phases that are not invite-only. Voting still needs enrolment.
- Commenting, liking and following need only view. 0021 asks for `SUBMIT_PROPOSALS`.
- An open process no longer reaches signed-out visitors, which 0021's public grant does today. How existing public decisions map onto open processes and phase settings is deferred.
- A closed process with no phase invites is visible to its admins only. Removing a user's last phase invite hides a closed process from them.
- This answers the question 0024 left open: a direct permission on a phase decides what its holder may do in that phase.
- For these processes, this ADR overrides parts of 0021: "a phase profile admits nobody", the public grant, the decision's `Participant` role, and the check-table rows for viewing, submitting, voting, commenting, liking and following. The rest of 0021 stands: profiles, permission bits, the `profile: ADMIN` and `decisions: ADMIN` split for management, proposal access and caching. 0021 is marked when the old builder is removed.
- Phase invitees and users who submitted, reviewed, voted or developed count as participants for notifications. That widens [0002](./0002-process-participant-for-notifications.md), which counts members, submitters and invited collaborators. Review decides whether this belongs here or in its own ADR.
