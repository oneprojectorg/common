import { and, db, eq, inArray, isNull } from '@op/db/client';
import { ProcessStatus, processInstances, profileUsers } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { assertUserByAuthId } from '../assert';
import { resolvePhasesForAll } from './instancePhases';
import type { PhaseInstanceData } from './schemas/instanceData';

/**
 * When the "Create your first process" prompt went out. A process the viewer is
 * part of that finished after this still counts as having taken part since the
 * launch, so the prompt does not come back once that process completes.
 */
export const FIRST_PROCESS_PROMPT_LAUNCH_DATE = '2026-12-14T00:00:00.000Z';

/**
 * Whether the viewer is in line for the "Create your first process" prompt:
 * they have never created a process (drafts included) and have not been part
 * of a process since the prompt launched.
 *
 * Nothing records when a process completed, so a completed process counts from
 * the end date of its last phase. One with no end date counts as finished
 * before the launch.
 *
 * Whether the viewer may create a process at all is a feature flag, which the
 * caller checks.
 */
export const getFirstProcessPrompt = async ({
  user,
}: {
  user: User;
}): Promise<{ isEligible: boolean }> => {
  const dbUser = await assertUserByAuthId(user.id);
  // The individual profile owns every process its user creates, even one made
  // while acting as an organization.
  const ownerProfileId = dbUser.profileId;

  const [created, memberships] = await Promise.all([
    ownerProfileId
      ? db
          .select({ id: processInstances.id })
          .from(processInstances)
          .where(
            and(
              eq(processInstances.ownerProfileId, ownerProfileId),
              isNull(processInstances.deletedAt),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
    db
      .select({
        id: processInstances.id,
        status: processInstances.status,
      })
      .from(processInstances)
      .innerJoin(
        profileUsers,
        eq(profileUsers.profileId, processInstances.profileId),
      )
      .where(
        and(
          eq(profileUsers.authUserId, user.id),
          inArray(processInstances.status, [
            ProcessStatus.PUBLISHED,
            ProcessStatus.COMPLETED,
          ]),
          isNull(processInstances.deletedAt),
        ),
      ),
  ]);

  if (created.length > 0) {
    return { isEligible: false };
  }

  if (memberships.some(({ status }) => status === ProcessStatus.PUBLISHED)) {
    return { isEligible: false };
  }

  if (memberships.length === 0) {
    return { isEligible: true };
  }

  const completedInstances = await db
    .select({
      id: processInstances.id,
      instanceData: processInstances.instanceData,
    })
    .from(processInstances)
    .where(
      inArray(
        processInstances.id,
        memberships.map(({ id }) => id),
      ),
    );
  const completed = await resolvePhasesForAll({
    instances: completedInstances,
  });

  return {
    isEligible: !completed.some(({ phases }) => hasEndedAfterLaunch(phases)),
  };
};

const hasEndedAfterLaunch = (phases: readonly PhaseInstanceData[]): boolean => {
  const lastEndDate = phases.at(-1)?.endDate;
  if (!lastEndDate) {
    return false;
  }

  const endedAt = new Date(lastEndDate).getTime();

  return (
    !Number.isNaN(endedAt) &&
    endedAt > new Date(FIRST_PROCESS_PROMPT_LAUNCH_DATE).getTime()
  );
};
