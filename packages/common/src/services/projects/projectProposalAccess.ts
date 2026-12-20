import { and, db, eq, inArray, isNull } from '@op/db/client';
import { profiles, proposals } from '@op/db/schema';
import { permission } from 'access-zones';

import { NotFoundError, UnauthorizedError, ValidationError } from '../../utils';
import { type AccessUser, assertInstanceProfileAccess } from '../access';
import { assertOrgAccess, assertProfileAccess } from '../assert';
import { getSelectedProposalIds } from '../decision/getSelectedProposalIds';
import { notSuperseded } from '../decision/proposalSupersession';
import {
  type ProposalReadContext,
  getProposalReadContext,
} from '../decision/proposalVisibility';
import {
  STEWARDSHIP_PERMISSIONS,
  assertStewardOrganizations,
  getActingForStewardProfileIds,
} from './projectAuth';

export type ConvertibleProposal = {
  id: string;
  profileId: string;
  /** The proposal's title, which is its profile's name. */
  title: string;
  proposalData: unknown;
  formSchemaId: string | null;
};

/**
 * Who stewards the projects made from a process's proposals: the organization
 * that runs the process, or, when a person runs it, the organizations the
 * caller picks among those they may create in.
 */
export type ProposalProjectStewardship =
  | { runBy: 'organization'; stewardProfileId: string }
  | { runBy: 'individual' };

/**
 * Asserts the caller may make projects from the proposals of a process: they
 * administer its decisions, and they may make a project in the organization
 * that runs it. When a person runs the process, they need an organization
 * they may make a project in.
 */
export const assertCanCreateProjectsFromProposals = async ({
  user,
  processInstanceId,
}: {
  user: AccessUser;
  processInstanceId: string;
}): Promise<ProposalProjectStewardship> => {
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

  const runnerProfileId = instance.stewardProfileId ?? instance.ownerProfileId;
  const organization = await db.query.organizations.findFirst({
    where: { profileId: runnerProfileId },
    columns: { id: true },
  });

  if (!organization) {
    const creatableProfileIds = await getCreatableOrganizationProfileIds({
      user,
    });

    if (creatableProfileIds.size === 0) {
      throw new UnauthorizedError('Not authorized');
    }

    return { runBy: 'individual' };
  }

  await assertOrgAccess({
    user,
    organizationId: organization.id,
    permissions: STEWARDSHIP_PERMISSIONS,
  });

  return { runBy: 'organization', stewardProfileId: runnerProfileId };
};

/**
 * Asserts the stewards the caller chose for projects made from proposals, and
 * returns the steward profile ids. A process an organization runs takes no
 * choice: that organization stewards. A process a person runs needs at least
 * one organization, each one the caller may make a project in.
 */
export const assertProposalProjectStewardProfileIds = async ({
  user,
  stewardship,
  stewardProfileIds,
}: {
  user: AccessUser;
  stewardship: ProposalProjectStewardship;
  stewardProfileIds?: string[];
}): Promise<string[]> => {
  if (stewardship.runBy === 'organization') {
    if (stewardProfileIds) {
      throw new ValidationError(
        'The organization that runs the process stewards its projects',
        {
          stewardProfileIds: 'Leave out when an organization runs the process',
        },
      );
    }

    return [stewardship.stewardProfileId];
  }

  if (!stewardProfileIds) {
    throw new ValidationError(
      'Choose the organizations that steward the projects',
      {
        stewardProfileIds: 'Required when a person runs the process',
      },
    );
  }

  const uniqueStewardProfileIds = [...new Set(stewardProfileIds)];
  const organizations = await assertStewardOrganizations({
    stewardProfileIds: uniqueStewardProfileIds,
  });

  await Promise.all(
    organizations.map((organization) =>
      assertOrgAccess({
        user,
        organizationId: organization.id,
        permissions: STEWARDSHIP_PERMISSIONS,
      }),
    ),
  );

  return uniqueStewardProfileIds;
};

/**
 * How the caller reads the proposals of a project's process, as its Results
 * page admits them. Null when the caller cannot read the process.
 */
export const getProjectProposalReadContext = async ({
  user,
  processInstanceId,
}: {
  user: AccessUser;
  processInstanceId: string;
}): Promise<ProposalReadContext | null> => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { profileId: true, ownerProfileId: true },
  });

  if (!instance) {
    return null;
  }

  try {
    const decisionRoles = await assertInstanceProfileAccess({
      user,
      instance,
      profilePermissions: { decisions: permission.READ },
      orgFallbackPermissions: { decisions: permission.READ },
    });

    return getProposalReadContext({ user, decisionRoles });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return null;
    }

    throw error;
  }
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

/** The profile ids of the caller's organizations that they may make a project in. */
export const getCreatableOrganizationProfileIds = async ({
  user,
}: {
  user: AccessUser;
}): Promise<Set<string>> => {
  const organizationUsers = await db.query.organizationUsers.findMany({
    where: { authUserId: user.id },
    columns: {},
    with: { organization: { columns: { id: true, profileId: true } } },
  });

  return getActingForStewardProfileIds({
    user,
    organizations: organizationUsers.map(({ organization }) => organization),
  });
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
