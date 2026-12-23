import { GLOBAL_USER_IDS } from '@op/core';
import { type TransactionType, db } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import { logger } from '@op/logging';

import { CommonError } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { setProfileUserPermissions } from '../access/setProfileUserPermissions';
import {
  getNormalizedDirectPermissions,
  getNormalizedRoles,
  zonePermissionsWhere,
} from '../access/utils';
import { listPhases } from './phaseHelpers';
import { lockPhaseInvitees } from './phaseInvitees';
import {
  type PhaseInviteBackfillInvite,
  type PhaseInviteBackfillMember,
  getPhaseInviteBackfill,
} from './utils/phaseInviteBackfill';

export type PhaseInviteBackfillReport = {
  instanceId: string;
  name: string | null;
  /** Members of the decision who are not admins. */
  members: number;
  admins: number;
  invitesAdded: number;
  viewOnlyInvites: number;
  /** Invites not added because the member is already on a phase. */
  skipped: number;
};

/** Every decision, oldest first, or the ones named. */
export const listPhaseInviteBackfillInstances = (instanceIds: string[]) =>
  db.query.processInstances.findMany({
    where: instanceIds.length > 0 ? { id: { in: instanceIds } } : undefined,
    columns: { id: true, name: true },
    orderBy: { createdAt: 'asc' },
  });

/**
 * Invites each member of a decision who is not an admin to the phases their
 * roles on the decision let them take part in, as `getPhaseInviteBackfill`
 * plans it. Adds only: a phase the member is already on keeps its bits.
 * Sends no email and emits no event.
 */
export const backfillInstancePhaseInvites = async ({
  instanceId,
  dryRun,
}: {
  instanceId: string;
  dryRun: boolean;
}): Promise<PhaseInviteBackfillReport> => {
  const { report, added } = await db.transaction(async (tx) => {
    const instance = await tx.query.processInstances.findFirst({
      where: { id: instanceId },
      columns: { name: true, profileId: true },
    });
    if (!instance) {
      throw new CommonError(`Instance ${instanceId} disappeared mid-run`);
    }

    const phases = [
      ...(await listPhases({ db: tx, processInstanceId: instanceId })),
    ].sort((a, b) => a.profileId.localeCompare(b.profileId));
    // In the order acceptPhaseInvites takes them.
    for (const phase of phases) {
      await lockPhaseInvitees({ tx, phaseProfileId: phase.profileId });
    }

    const members = instance.profileId
      ? await readMembers({
          tx,
          decisionProfileId: instance.profileId,
          phaseProfileIds: phases.map((phase) => phase.profileId),
        })
      : [];

    const plan = getPhaseInviteBackfill({
      members,
      phases: phases.map((phase) => ({
        profileId: phase.profileId,
        sortOrder: phase.sortOrder,
        rules: phase.data.rules,
      })),
    });
    const invites = [...plan.invites, ...plan.viewOnlyInvites];

    if (!dryRun) {
      await insertPhaseInvites({ tx, invites });
    }

    return {
      report: {
        instanceId,
        name: instance.name,
        members: plan.members,
        admins: plan.admins,
        invitesAdded: plan.invites.length,
        viewOnlyInvites: plan.viewOnlyInvites.length,
        skipped: plan.skipped,
      },
      added: dryRun ? [] : invites,
    };
  });

  await Promise.all(
    added.map(({ authUserId, phaseProfileId }) =>
      invalidateProfileUserAccessCache({
        authUserId,
        profileId: phaseProfileId,
      }),
    ),
  );

  logger.info('Backfill phase invites: instance done', {
    mode: dryRun ? 'dry run' : 'write',
    ...report,
  });

  return report;
};

const readMembers = async ({
  tx,
  decisionProfileId,
  phaseProfileIds,
}: {
  tx: TransactionType;
  decisionProfileId: string;
  phaseProfileIds: string[];
}): Promise<PhaseInviteBackfillMember[]> => {
  const rows = (
    await tx.query.profileUsers.findMany({
      where: { profileId: decisionProfileId },
      columns: { authUserId: true },
      with: {
        roles: {
          with: {
            accessRole: {
              with: {
                zonePermissions: {
                  where: zonePermissionsWhere(decisionProfileId),
                  with: { accessZone: true },
                },
              },
            },
          },
        },
        zonePermissions: {
          with: { accessZone: { columns: { name: true } } },
        },
      },
    })
  ).filter((row) => !GLOBAL_USER_IDS.some((id) => id === row.authUserId));

  const authUserIds = [...new Set(rows.map((row) => row.authUserId))];
  const phaseRows =
    authUserIds.length > 0 && phaseProfileIds.length > 0
      ? await tx.query.profileUsers.findMany({
          where: {
            profileId: { in: phaseProfileIds },
            authUserId: { in: authUserIds },
          },
          columns: { profileId: true, authUserId: true },
        })
      : [];

  return authUserIds.map((authUserId) => {
    const access: Record<string, number> = {};
    for (const row of rows.filter((row) => row.authUserId === authUserId)) {
      const grants = [
        ...getNormalizedRoles(row.roles, { profileId: decisionProfileId }),
        ...getNormalizedDirectPermissions(row.zonePermissions),
      ];
      for (const grant of grants) {
        for (const [zone, bits] of Object.entries(grant.access)) {
          access[zone] = (access[zone] ?? 0) | bits;
        }
      }
    }
    return {
      authUserId,
      access,
      phaseProfileIds: new Set(
        phaseRows
          .filter((row) => row.authUserId === authUserId)
          .map((row) => row.profileId),
      ),
    };
  });
};

// What addPhaseInvitee writes for a person with an account.
const insertPhaseInvites = async ({
  tx,
  invites,
}: {
  tx: TransactionType;
  invites: PhaseInviteBackfillInvite[];
}): Promise<void> => {
  if (invites.length === 0) {
    return;
  }
  const accounts = await tx.query.users.findMany({
    where: {
      authUserId: {
        in: [...new Set(invites.map((invite) => invite.authUserId))],
      },
    },
    columns: { authUserId: true, email: true, name: true },
  });

  for (const { authUserId, phaseProfileId, decisions } of invites) {
    const account = accounts.find((row) => row.authUserId === authUserId);
    const [member] = await tx
      .insert(profileUsers)
      .values({
        authUserId,
        profileId: phaseProfileId,
        email: account?.email,
        name: account?.name,
      })
      .returning({ id: profileUsers.id });
    if (!member) {
      throw new CommonError('Failed to add the person to the phase');
    }
    await setProfileUserPermissions({
      tx,
      profileUserId: member.id,
      permissions: { decisions },
    });
  }
};
