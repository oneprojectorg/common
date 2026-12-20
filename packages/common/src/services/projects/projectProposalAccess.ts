import { and, db, eq, inArray, isNull } from '@op/db/client';
import { profiles, proposals } from '@op/db/schema';
import { permission } from 'access-zones';

import { NotFoundError, UnauthorizedError, ValidationError } from '../../utils';
import type { AccessUser } from '../access';
import { assertOrgAccess, assertProfileAccess } from '../assert';
import { getSelectedProposalIds } from '../decision/getSelectedProposalIds';
import { notSuperseded } from '../decision/proposalSupersession';
import { STEWARDSHIP_PERMISSIONS } from './projectAuth';

export type ConvertibleProposal = {
  id: string;
  profileId: string;
  /** The proposal's title, which is its profile's name. */
  title: string;
  proposalData: unknown;
  formSchemaId: string | null;
};

/**
 * Asserts the caller may make projects from the proposals of a process: they
 * administer its decisions, and they may make a project in the organization
 * that runs it, which stewards the new project. Returns that organization's
 * profile id.
 */
export const assertCanCreateProjectsFromProposals = async ({
  user,
  processInstanceId,
}: {
  user: AccessUser;
  processInstanceId: string;
}): Promise<{ stewardProfileId: string }> => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { profileId: true, ownerProfileId: true, stewardProfileId: true },
  });

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  if (!instance.profileId) {
    throw new UnauthorizedError('Not authorized');
  }

  await assertProfileAccess({
    user,
    profileId: instance.profileId,
    permissions: { decisions: permission.ADMIN },
  });

  const stewardProfileId = instance.stewardProfileId ?? instance.ownerProfileId;
  const organization = await db.query.organizations.findFirst({
    where: { profileId: stewardProfileId },
    columns: { id: true },
  });

  // Only an organization stewards a project.
  if (!organization) {
    throw new UnauthorizedError('Not authorized');
  }

  await assertOrgAccess({
    user,
    organizationId: organization.id,
    permissions: STEWARDSHIP_PERMISSIONS,
  });

  return { stewardProfileId };
};

/** Whether the caller passes {@link assertCanCreateProjectsFromProposals}. */
export const canCreateProjectsFromProposals = async ({
  user,
  processInstanceId,
}: {
  user: AccessUser;
  processInstanceId: string;
}): Promise<boolean> => {
  try {
    await assertCanCreateProjectsFromProposals({ user, processInstanceId });

    return true;
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return false;
    }

    throw error;
  }
};

/**
 * Asserts each proposal belongs to the process, is in its current successful
 * selection and was not merged into another, and returns them in the order
 * of `proposalIds`.
 */
export const assertProposalsConvertible = async ({
  processInstanceId,
  proposalIds,
}: {
  processInstanceId: string;
  proposalIds: string[];
}): Promise<ConvertibleProposal[]> => {
  const uniqueProposalIds = [...new Set(proposalIds)];

  const [rows, selectedProposalIds] = await Promise.all([
    db
      .select({
        id: proposals.id,
        profileId: proposals.profileId,
        title: profiles.name,
        proposalData: proposals.proposalData,
        formSchemaId: proposals.formSchemaId,
      })
      .from(proposals)
      .innerJoin(profiles, eq(profiles.id, proposals.profileId))
      .where(
        and(
          eq(proposals.processInstanceId, processInstanceId),
          inArray(proposals.id, uniqueProposalIds),
          isNull(proposals.deletedAt),
          notSuperseded({
            proposalId: proposals.id,
            processInstanceId: proposals.processInstanceId,
          }),
        ),
      ),
    getSelectedProposalIds(processInstanceId),
  ]);

  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const convertible = uniqueProposalIds.flatMap((proposalId) => {
    const row = rowsById.get(proposalId);

    return row && selectedProposalIds.has(proposalId) ? [row] : [];
  });

  if (convertible.length < uniqueProposalIds.length) {
    throw new ValidationError(
      'Only selected proposals of this process can become projects',
    );
  }

  return convertible;
};
