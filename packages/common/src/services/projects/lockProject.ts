import { type TransactionType, eq } from '@op/db/client';
import { projects } from '@op/db/schema';

import { NotFoundError } from '../../utils';

/**
 * Locks the project row until the transaction ends, so two steward changes
 * on one project count the links one after the other.
 */
export const lockProject = async ({
  tx,
  projectId,
}: {
  tx: TransactionType;
  projectId: string;
}): Promise<void> => {
  const [locked] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId))
    .for('update');

  if (!locked) {
    throw new NotFoundError('Project', projectId);
  }
};
