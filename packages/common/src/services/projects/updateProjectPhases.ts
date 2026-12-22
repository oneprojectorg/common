import {
  type TransactionType,
  and,
  count,
  db,
  eq,
  exists,
  inArray,
  notExists,
  or,
} from '@op/db/client';
import {
  processInstances,
  profileStatusUpdates,
  projects,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { CommonError, ConflictError, NotFoundError } from '../../utils';
import { isRecord } from '../../utils/isRecord';
import { assertProfileAccess } from '../assert';
import { lockProcessInstanceOrThrow } from '../decision/lockProcessInstance';
import {
  getFirstProjectPhaseId,
  parseStoredProjectPhases,
  resolveProjectPhases,
} from './projectPhases';
import type { ProjectPhaseStatus, UpdateProjectPhasesInput } from './schemas';

type ProjectPhasesChange = {
  phases: ProjectPhaseStatus[];
  addedCount: number;
  removedCount: number;
  renamedCount: number;
  recoloredCount: number;
};

/**
 * Replaces the phase list of a process's projects, in
 * `instanceData.config.projectPhases`. Takes the process admin bit, as the
 * process settings do. A phase that a project of the process has or has had
 * cannot be removed; a rename keeps the id, so projects keep their phase. The
 * kind of each phase follows from its place in the list.
 */
export const updateProjectPhases = async ({
  user,
  processInstanceId,
  phases,
}: UpdateProjectPhasesInput & { user: User }): Promise<ProjectPhasesChange> => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { profileId: true },
  });

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  if (!instance.profileId) {
    throw new CommonError('Decision instance has no profile');
  }

  await assertProfileAccess({
    user,
    profileId: instance.profileId,
    permissions: { decisions: permission.ADMIN },
  });

  return db.transaction(async (tx) => {
    // Status writers hold a share lock on the process, so no project moves
    // into a phase while this save removes it.
    const locked = await lockProcessInstanceOrThrow({
      db: tx,
      instanceId: processInstanceId,
    });
    const previous = resolveProjectPhases(
      parseStoredProjectPhases(locked.instanceData),
    );
    const nextIds = new Set(phases.map(({ id }) => id));
    const removedIds = previous
      .map(({ id }) => id)
      .filter((id) => !nextIds.has(id));

    if (removedIds.length > 0) {
      const projectCount = await countProjectsInPhases({
        tx,
        processInstanceId,
        phaseIds: removedIds,
        firstPhaseId: getFirstProjectPhaseId(previous),
      });

      if (projectCount > 0) {
        throw new ConflictError(
          'A removed phase is or was the phase of a project of this process',
          { projectCount },
        );
      }
    }

    const instanceData = isRecord(locked.instanceData)
      ? locked.instanceData
      : {};
    const config = isRecord(instanceData.config) ? instanceData.config : {};

    await tx
      .update(processInstances)
      .set({
        instanceData: {
          ...instanceData,
          config: { ...config, projectPhases: phases },
        },
        updatedAt: new Date().toISOString(),
      })
      .where(eq(processInstances.id, processInstanceId));

    const previousById = new Map(previous.map((phase) => [phase.id, phase]));
    const kept = phases.flatMap((phase) => {
      const before = previousById.get(phase.id);
      return before ? [{ phase, before }] : [];
    });

    return {
      phases: resolveProjectPhases(phases),
      addedCount: phases.length - kept.length,
      removedCount: removedIds.length,
      renamedCount: kept.filter(
        ({ phase, before }) => before.label !== phase.label,
      ).length,
      recoloredCount: kept.filter(
        ({ phase, before }) => before.color !== phase.color,
      ).length,
    };
  });
};

/**
 * The projects of the process that have or had one of the phases. A project
 * with no status update is in the first phase of the list.
 */
const countProjectsInPhases = async ({
  tx,
  processInstanceId,
  phaseIds,
  firstPhaseId,
}: {
  tx: TransactionType;
  processInstanceId: string;
  phaseIds: string[];
  firstPhaseId: string;
}): Promise<number> => {
  const statusRows = (phaseIdsOnly?: string[]) =>
    tx
      .select({ id: profileStatusUpdates.id })
      .from(profileStatusUpdates)
      .where(
        and(
          eq(profileStatusUpdates.profileId, projects.profileId),
          phaseIdsOnly
            ? inArray(profileStatusUpdates.status, phaseIdsOnly)
            : undefined,
        ),
      );

  const [row] = await tx
    .select({ projectCount: count() })
    .from(projects)
    .where(
      and(
        eq(projects.processInstanceId, processInstanceId),
        or(
          exists(statusRows(phaseIds)),
          phaseIds.includes(firstPhaseId) ? notExists(statusRows()) : undefined,
        ),
      ),
    );

  return row?.projectCount ?? 0;
};
