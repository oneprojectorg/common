import { RejectionReason } from '@op/common/client';
import { TestDecisionsDataManager } from '@op/common/testing';
import { and, db, eq } from '@op/db/client';
import { organizationUsers } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { seedCategorisedProposals } from '../../../test/helpers/categorisedProposalsTestUtils';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const sortByCategory = (rows: { categoryId: string; count: number }[]) =>
  [...rows].sort((a, b) => a.categoryId.localeCompare(b.categoryId));

describe.concurrent('decision.getProposalFilterCounts', () => {
  it('counts every option when no filter is on', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, categories } =
      await seedCategorisedProposals({
        task,
        onTestFinished,
      });

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
    });

    expect(counts.statuses).toEqual({ all: 4, notAdvanced: 0, liked: 0 });
    expect(sortByCategory(counts.categories)).toEqual(
      sortByCategory([
        { categoryId: categories.parksId, count: 2 },
        { categoryId: categories.streetsId, count: 2 },
      ]),
    );
  });

  it('keeps the category pick out of the category counts but in the status counts', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, categories } =
      await seedCategorisedProposals({
        task,
        onTestFinished,
      });

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
      categoryIds: [categories.parksId],
    });

    expect(counts.statuses.all).toBe(2);
    expect(sortByCategory(counts.categories)).toEqual(
      sortByCategory([
        { categoryId: categories.parksId, count: 2 },
        { categoryId: categories.streetsId, count: 2 },
      ]),
    );
  });

  it('keeps the status pick out of the status counts but in the category counts', async ({
    task,
    onTestFinished,
  }) => {
    const { caller, processInstanceId, proposals, categories } =
      await seedCategorisedProposals({ task, onTestFinished });

    await caller.decision.addProposalRelationship({
      targetProfileId: proposals.both.profileId,
      relationshipType: 'likes',
    });
    const me = await caller.account.getMyAccount();
    const myProfileId = me?.currentProfile?.id;
    if (!myProfileId) {
      throw new Error('Expected the caller to have a profile');
    }

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
      likedByProfileId: myProfileId,
    });

    expect(counts.statuses).toEqual({ all: 4, notAdvanced: 0, liked: 1 });
    expect(sortByCategory(counts.categories)).toEqual(
      sortByCategory([
        { categoryId: categories.parksId, count: 1 },
        { categoryId: categories.streetsId, count: 1 },
      ]),
    );
  });

  it('counts not-advanced proposals', async ({ task, onTestFinished }) => {
    const { caller, processInstanceId, proposals, categories } =
      await seedCategorisedProposals({ task, onTestFinished });

    await caller.decision.rejectProposal({
      proposalId: proposals.streets.id,
      reason: RejectionReason.INELIGIBLE,
    });

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
      notAdvanced: true,
    });

    expect(counts.statuses.notAdvanced).toBe(1);
    expect(counts.categories).toEqual([
      { categoryId: categories.streetsId, count: 1 },
    ]);
  });

  it('applies the search to every count', async ({ task, onTestFinished }) => {
    const { caller, processInstanceId, categories } =
      await seedCategorisedProposals({
        task,
        onTestFinished,
      });

    const counts = await caller.decision.getProposalFilterCounts({
      processInstanceId,
      search: 'Parks',
    });

    expect(counts.statuses.all).toBe(1);
    expect(counts.categories).toEqual([
      { categoryId: categories.parksId, count: 1 },
    ]);
  });

  it('refuses a caller with no access to the instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const outsider = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [],
    });
    await db
      .delete(organizationUsers)
      .where(
        and(
          eq(organizationUsers.authUserId, outsider.authUserId),
          eq(organizationUsers.organizationId, setup.organization.id),
        ),
      );
    const outsiderCaller = await createAuthenticatedCaller(outsider.email);

    await expect(
      outsiderCaller.decision.getProposalFilterCounts({
        processInstanceId: setup.instance.instance.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it("refuses a caller asking for another member's likes", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const createMember = () =>
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [setup.instance.profileId],
      });
    const [liker, snoop] = await Promise.all([createMember(), createMember()]);
    const snoopCaller = await createAuthenticatedCaller(snoop.email);

    await expect(
      snoopCaller.decision.getProposalFilterCounts({
        processInstanceId: setup.instance.instance.id,
        likedByProfileId: liker.profileId,
      }),
    ).rejects.toThrow();
  });
});

const UNKNOWN_INSTANCE_ID = randomUUID();

describeDecisionAccessTierGating('decision.getProposalFilterCounts', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectPassesAccessTierGate(
        caller.decision.getProposalFilterCounts({
          processInstanceId: UNKNOWN_INSTANCE_ID,
        }),
      );
    },
  ),
  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectPassesAccessTierGate(
        caller.decision.getProposalFilterCounts({
          processInstanceId: UNKNOWN_INSTANCE_ID,
        }),
      );
    },
  ),
  userJwtNonPublic: accessTierGatingCell(
    'admits out-of-network user-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectPassesAccessTierGate(
        caller.decision.getProposalFilterCounts({
          processInstanceId: UNKNOWN_INSTANCE_ID,
        }),
      );
    },
  ),
  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.decision.getProposalFilterCounts({
          processInstanceId: UNKNOWN_INSTANCE_ID,
        }),
      );
    },
  ),
});
