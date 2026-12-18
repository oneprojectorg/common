import {
  TEST_PERMISSION_BITS,
  TestDecisionsDataManager,
  createCategoryReviewer,
  createDevelopPhaseSetup,
  grantInstanceReviewerRole,
  grantInstanceRole,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { categoryReviewers, proposalCategories } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import { createCategoryDevelopReviewer } from '../../../test/helpers/categoryDevelopTestUtils';
import {
  createEligibleReviewer,
  injectInstanceCategories,
  seedTwoCategories,
} from '../../../test/helpers/categoryTestUtils';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

type OnTestFinished = (fn: () => void | Promise<void>) => void;

/** An instance in its first phase ("initial") with two configured categories. */
async function createStatusSetup({
  testData,
  onTestFinished,
}: {
  testData: TestDecisionsDataManager;
  onTestFinished: OnTestFinished;
}) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instanceId = setup.instance.instance.id;
  const { terms, configCategories } = await seedTwoCategories(onTestFinished);
  const [termA, termB] = terms;
  if (!termA || !termB) {
    throw new Error('Expected two category terms');
  }
  await injectInstanceCategories(instanceId, configCategories);

  return { setup, instanceId, termA, termB, configCategories };
}

async function tagProposals({
  proposalIds,
  taxonomyTermId,
}: {
  proposalIds: string[];
  taxonomyTermId: string;
}) {
  await db
    .insert(proposalCategories)
    .values(proposalIds.map((proposalId) => ({ proposalId, taxonomyTermId })))
    .onConflictDoNothing();
}

async function stampRow({ id, at }: { id: string; at: string }) {
  await db
    .update(categoryReviewers)
    .set({ data: { developConfirmedAt: at } })
    .where(eq(categoryReviewers.id, id));
}

function profileOf(profileId: string) {
  return {
    id: profileId,
    name: expect.any(String),
    slug: expect.any(String),
    avatarImage: null,
  };
}

describe.concurrent('listCategoryReviewerStatus', () => {
  it('returns the stamps of the current phase category reviewers only', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, termA } = await createStatusSetup({
      testData,
      onTestFinished,
    });
    const [confirmed, open, otherPhase, noPhase] = await Promise.all(
      [0, 1, 2, 3].map(() =>
        testData.createMemberUser({ organization: setup.organization }),
      ),
    );
    if (!confirmed || !open || !otherPhase || !noPhase) {
      throw new Error('Expected four members');
    }

    const at = new Date().toISOString();
    const [confirmedRow, , otherPhaseRow, noPhaseRow] = await Promise.all([
      createCategoryReviewer({
        processInstanceId: instanceId,
        taxonomyTermId: termA.id,
        reviewerProfileId: confirmed.profileId,
        phaseId: 'initial',
      }),
      createCategoryReviewer({
        processInstanceId: instanceId,
        taxonomyTermId: termA.id,
        reviewerProfileId: open.profileId,
        phaseId: 'initial',
      }),
      createCategoryReviewer({
        processInstanceId: instanceId,
        taxonomyTermId: termA.id,
        reviewerProfileId: otherPhase.profileId,
        phaseId: 'final',
      }),
      createCategoryReviewer({
        processInstanceId: instanceId,
        taxonomyTermId: termA.id,
        reviewerProfileId: noPhase.profileId,
        phaseId: null,
      }),
    ]);
    await Promise.all(
      [confirmedRow, otherPhaseRow, noPhaseRow].map((row) =>
        stampRow({ id: row.id, at }),
      ),
    );

    const adminCaller = await createAuthenticatedCaller(setup.userEmail);
    const result = await adminCaller.decision.listCategoryReviewerStatus({
      processInstanceId: instanceId,
    });

    const categoryA = result.items.find((c) => c.category.id === termA.id);
    expect(categoryA?.reviewers).toHaveLength(2);
    expect(categoryA?.reviewers).toEqual(
      expect.arrayContaining([
        {
          reviewerProfileId: confirmed.profileId,
          developConfirmedAt: at,
          profile: profileOf(confirmed.profileId),
        },
        {
          reviewerProfileId: open.profileId,
          developConfirmedAt: null,
          profile: profileOf(open.profileId),
        },
      ]),
    );
  });

  it('returns a category with no category reviewer for the current phase with empty reviewers', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, termA, termB } = await createStatusSetup({
      testData,
      onTestFinished,
    });
    const reviewer = await testData.createMemberUser({
      organization: setup.organization,
    });
    await createCategoryReviewer({
      processInstanceId: instanceId,
      taxonomyTermId: termA.id,
      reviewerProfileId: reviewer.profileId,
      phaseId: 'initial',
    });

    const adminCaller = await createAuthenticatedCaller(setup.userEmail);
    const result = await adminCaller.decision.listCategoryReviewerStatus({
      processInstanceId: instanceId,
    });

    expect(result.items).toHaveLength(2);
    expect(
      result.items.find((c) => c.category.id === termB.id)?.reviewers,
    ).toEqual([]);
  });

  it('keeps the stamp when the Process Builder saves the instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, termA, configCategories } =
      await createStatusSetup({ testData, onTestFinished });
    const reviewer = await createEligibleReviewer({
      testData,
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const row = await createCategoryReviewer({
      processInstanceId: instanceId,
      taxonomyTermId: termA.id,
      reviewerProfileId: reviewer.profileId,
      phaseId: 'initial',
    });
    const at = new Date().toISOString();
    await stampRow({ id: row.id, at });

    const adminCaller = await createAuthenticatedCaller(setup.userEmail);
    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      name: 'Renamed',
      config: { categories: configCategories },
    });
    await adminCaller.decision.addCategoryReviewer({
      processInstanceId: instanceId,
      taxonomyTermId: termA.id,
      reviewerProfileId: reviewer.profileId,
      phaseId: 'initial',
    });

    const result = await adminCaller.decision.listCategoryReviewerStatus({
      processInstanceId: instanceId,
    });

    expect(
      result.items.find((c) => c.category.id === termA.id)?.reviewers,
    ).toEqual([
      {
        reviewerProfileId: reviewer.profileId,
        developConfirmedAt: at,
        profile: profileOf(reviewer.profileId),
      },
    ]);
  });

  it('counts the sources of the previous phase and the submitted entries of each category', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const [
      { setup, instanceId, source, otherSources },
      { terms, configCategories },
    ] = await Promise.all([
      createDevelopPhaseSetup({ testData, sourceCount: 3 }),
      seedTwoCategories(onTestFinished),
    ]);
    const [termA, termB] = terms;
    const [secondSource, thirdSource] = otherSources;
    if (!termA || !termB || !secondSource || !thirdSource) {
      throw new Error('Expected two category terms and three sources');
    }
    await injectInstanceCategories(instanceId, configCategories);

    const developer = await createCategoryDevelopReviewer({
      testData,
      setup,
      rows: [{ taxonomyTermId: termA.id, phaseId: 'final' }],
    });
    const developerCaller = await createAuthenticatedCaller(developer.email);
    const createEntry = async (sourceId: string) => {
      const entry = await developerCaller.decision.createDevelopedProposal({
        processInstanceId: instanceId,
        sourceProposalIds: [sourceId],
        proposalData: { title: 'Developed' },
      });
      testData.trackProfileForCleanup(entry.profileId);
      return entry;
    };
    const submittedEntry = await createEntry(source.id);
    const draftEntry = await createEntry(secondSource.id);
    const draftEntryOfB = await createEntry(thirdSource.id);
    await developerCaller.decision.submitDevelopedProposal({
      proposalId: submittedEntry.id,
    });
    await Promise.all([
      tagProposals({
        proposalIds: [
          source.id,
          secondSource.id,
          submittedEntry.id,
          draftEntry.id,
        ],
        taxonomyTermId: termA.id,
      }),
      tagProposals({
        proposalIds: [thirdSource.id, draftEntryOfB.id],
        taxonomyTermId: termB.id,
      }),
    ]);

    const adminCaller = await createAuthenticatedCaller(setup.userEmail);
    const result = await adminCaller.decision.listCategoryReviewerStatus({
      processInstanceId: instanceId,
    });

    const countsByCategory = new Map(
      result.items.map((item) => [
        item.category.id,
        { sourceCount: item.sourceCount, advancingCount: item.advancingCount },
      ]),
    );
    expect(countsByCategory.get(termA.id)).toEqual({
      sourceCount: 2,
      advancingCount: 1,
    });
    expect(countsByCategory.get(termB.id)).toEqual({
      sourceCount: 1,
      advancingCount: 0,
    });
  });

  it('lets a Develop Proposals holder and an admin without it read, and refuses Review alone', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await createStatusSetup({
      testData,
      onTestFinished,
    });
    const [developer, profileAdmin, reviewer, member] = await Promise.all([
      testData.createMemberUser({ organization: setup.organization }),
      testData.createMemberUser({ organization: setup.organization }),
      testData.createMemberUser({ organization: setup.organization }),
      testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [setup.instance.profileId],
      }),
    ]);
    await Promise.all([
      grantInstanceRole({
        instanceProfileId: setup.instance.profileId,
        authUserId: developer.authUserId,
        email: developer.email,
        roleName: `Developer ${developer.authUserId}`,
        decisionsPermission:
          TEST_PERMISSION_BITS.READ | TEST_PERMISSION_BITS.DEVELOP_PROPOSALS,
      }),
      grantInstanceRole({
        instanceProfileId: setup.instance.profileId,
        authUserId: profileAdmin.authUserId,
        email: profileAdmin.email,
        roleName: `Profile admin ${profileAdmin.authUserId}`,
        decisionsPermission: TEST_PERMISSION_BITS.READ,
        profilePermission:
          TEST_PERMISSION_BITS.READ | TEST_PERMISSION_BITS.ADMIN,
      }),
      grantInstanceReviewerRole({
        instanceProfileId: setup.instance.profileId,
        authUserId: reviewer.authUserId,
        email: reviewer.email,
        roleName: `Reviewer ${reviewer.authUserId}`,
      }),
    ]);

    const [developerCaller, profileAdminCaller, reviewerCaller, memberCaller] =
      await Promise.all([
        createAuthenticatedCaller(developer.email),
        createAuthenticatedCaller(profileAdmin.email),
        createAuthenticatedCaller(reviewer.email),
        createAuthenticatedCaller(member.email),
      ]);

    for (const caller of [developerCaller, profileAdminCaller]) {
      await expect(
        caller.decision.listCategoryReviewerStatus({
          processInstanceId: instanceId,
        }),
      ).resolves.toMatchObject({ items: expect.any(Array) });
    }

    for (const caller of [reviewerCaller, memberCaller]) {
      await expect(
        caller.decision.listCategoryReviewerStatus({
          processInstanceId: instanceId,
        }),
      ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    }
  });
});
