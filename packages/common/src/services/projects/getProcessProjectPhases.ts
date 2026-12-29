import type { AccessUser } from '../access';
import { getProjectPhases } from './getProjectPhases';
import { assertProcessInstancesReadAccess } from './listProjects';
import type { ProjectPhaseStatus } from './schemas';

/**
 * The phases every project of a decision process moves through, for anyone
 * who may read the process's results.
 */
export const getProcessProjectPhases = async ({
  user,
  processInstanceId,
}: {
  user: AccessUser;
  processInstanceId: string;
}): Promise<ProjectPhaseStatus[]> => {
  await assertProcessInstancesReadAccess({
    user,
    processInstanceIds: [processInstanceId],
  });

  return getProjectPhases({ processInstanceId });
};
