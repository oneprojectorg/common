import { permission } from 'access-zones';

import { PHASE_INVITEE_PERMISSION_MASK } from '../permissions';
import type { PhaseRules } from '../schemas/types';
import { getOpenPhasePermission } from './phaseInviteePermissions';

export type PhaseInviteBackfillMember = {
  authUserId: string;
  /** Bits per zone from the member's roles and direct grants on the decision. */
  access: Record<string, number>;
  /** Profiles of the phases the member is already on. */
  phaseProfileIds: ReadonlySet<string>;
};

export type PhaseInviteBackfillPhase = {
  profileId: string;
  sortOrder: number;
  rules?: PhaseRules | null;
};

export type PhaseInviteBackfillInvite = {
  authUserId: string;
  phaseProfileId: string;
  decisions: number;
};

export type PhaseInviteBackfill = {
  members: number;
  admins: number;
  invites: PhaseInviteBackfillInvite[];
  viewOnlyInvites: PhaseInviteBackfillInvite[];
  skipped: number;
};

/** The phase that shows the results: the last with results rules, else the last. */
export const getResultsPhase = <T extends PhaseInviteBackfillPhase>(
  phases: readonly T[],
): T | undefined => {
  const latestFirst = [...phases].sort((a, b) => b.sortOrder - a.sortOrder);
  return latestFirst.find((phase) => phase.rules?.results) ?? latestFirst[0];
};

const isProcessAdmin = ({ access }: PhaseInviteBackfillMember): boolean =>
  (((access.profile ?? 0) | (access.decisions ?? 0)) & permission.ADMIN) !== 0;

/**
 * The phase invites that give each member of a decision what their roles give
 * them: each phase whose actions they hold, with those actions. A member who
 * holds none of them, is on no phase and could read the decision may still
 * view the results phase.
 * Admins and the phases a member is already on are left alone.
 */
export const getPhaseInviteBackfill = ({
  members,
  phases,
}: {
  members: readonly PhaseInviteBackfillMember[];
  phases: readonly PhaseInviteBackfillPhase[];
}): PhaseInviteBackfill => {
  const ordered = [...phases].sort((a, b) => a.sortOrder - b.sortOrder);
  const resultsPhase = getResultsPhase(ordered);
  const backfill: PhaseInviteBackfill = {
    members: 0,
    admins: 0,
    invites: [],
    viewOnlyInvites: [],
    skipped: 0,
  };

  for (const member of members) {
    if (isProcessAdmin(member)) {
      backfill.admins += 1;
      continue;
    }
    backfill.members += 1;

    const memberActions =
      (member.access.decisions ?? 0) &
      PHASE_INVITEE_PERMISSION_MASK &
      ~permission.READ;
    const matched = ordered.flatMap((phase) => {
      const actions = memberActions & getOpenPhasePermission(phase.rules);
      return actions === 0 ? [] : [{ phase, actions }];
    });

    for (const { phase, actions } of matched) {
      if (member.phaseProfileIds.has(phase.profileId)) {
        backfill.skipped += 1;
        continue;
      }
      backfill.invites.push({
        authUserId: member.authUserId,
        phaseProfileId: phase.profileId,
        decisions: permission.READ | actions,
      });
    }

    if (matched.length > 0 || !resultsPhase) {
      continue;
    }
    if (
      member.phaseProfileIds.size > 0 ||
      ((member.access.decisions ?? 0) & permission.READ) === 0
    ) {
      backfill.skipped += 1;
      continue;
    }
    backfill.viewOnlyInvites.push({
      authUserId: member.authUserId,
      phaseProfileId: resultsPhase.profileId,
      decisions: permission.READ,
    });
  }

  return backfill;
};
