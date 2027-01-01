import { and, db, eq } from '@op/db/client';
import { proposals } from '@op/db/schema';
import { checkPermission, permission } from 'access-zones';

import { type AccessUser, getProfileAccessRoles } from '../access';
import { resolvePhases } from './instancePhases';
import { isDevelopWindowOpen } from './isDevelopWindowOpen';
import { isDevelopedEntry } from './proposalVisibility';

export const canEditProposalContent = async ({
  user,
  proposal,
  instance,
}: {
  user: AccessUser | undefined;
  proposal: { id: string; profileId: string };
  instance: {
    id: string;
    profileId: string | null;
    currentStateId: string | null;
    instanceData: unknown;
  };
}): Promise<boolean> => {
  const proposalRoles = await getProfileAccessRoles({
    user,
    profileId: proposal.profileId,
  });
  if (checkPermission({ profile: permission.READ }, proposalRoles)) {
    return true;
  }

  if (!instance.profileId) {
    return false;
  }
  const instanceRoles = await getProfileAccessRoles({
    user,
    profileId: instance.profileId,
  });
  if (
    !checkPermission(
      [{ profile: permission.ADMIN }, { decisions: permission.ADMIN }],
      instanceRoles,
    )
  ) {
    return false;
  }

  const [entry] = await db
    .select({ id: proposals.id })
    .from(proposals)
    .where(and(eq(proposals.id, proposal.id), isDevelopedEntry(proposals)))
    .limit(1);
  if (!entry) {
    return false;
  }

  const { phases } = await resolvePhases({
    instance: { id: instance.id, instanceData: instance.instanceData },
  });
  return isDevelopWindowOpen({ instance: { ...instance, phases } });
};
