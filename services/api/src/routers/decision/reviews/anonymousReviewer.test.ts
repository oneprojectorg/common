import { createDecisionRole, setProcessVisibility } from '@op/common';
import {
  TEST_PERMISSION_BITS,
  TestDecisionsDataManager,
  grantInstanceRole,
  setAnonymousParticipation,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { ProcessStatus, objectsInStorage, profiles } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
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

async function createAnonymousReviewer(
  taskId: string,
  onTestFinished: ConstructorParameters<typeof TestDecisionsDataManager>[1],
) {
  const testData = new TestDecisionsDataManager(taskId, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    status: ProcessStatus.PUBLISHED,
  });
  const processInstanceId = setup.instance.instance.id;
  const decisionProfileId = setup.instance.profileId;
  const phaseId = setup.instance.instance.currentStateId ?? 'initial';

  const reviewerRole = await createDecisionRole({
    name: 'Reviewer',
    profileId: decisionProfileId,
    permissions: {
      decisions: {
        type: 'decision',
        value: {
          create: false,
          read: true,
          update: false,
          delete: false,
          admin: false,
          inviteMembers: false,
          review: true,
          submitProposals: false,
          vote: false,
          developProposals: false,
        },
      },
    },
  });
  const reviewer = await testData.createMemberUser({
    organization: { id: setup.organization.id },
    instanceProfileIds: [decisionProfileId],
    roleIds: { [decisionProfileId]: reviewerRole.id },
  });
  const [avatar] = await db
    .insert(objectsInStorage)
    .values({ bucketId: 'assets', name: `anonymous-reviewer/${taskId}` })
    .returning();
  await db
    .update(profiles)
    .set({ avatarImageId: avatar!.id })
    .where(eq(profiles.id, reviewer.profileId));
  await setAnonymousParticipation(processInstanceId);
  await setProcessVisibility({
    user: reviewer.user,
    input: { processInstanceId, isAnonymous: true },
  });

  const reviewerProfile = await db.query.profiles.findFirst({
    where: { id: reviewer.profileId },
    columns: { name: true },
  });
  if (!reviewerProfile) {
    throw new Error('Expected the reviewer to have a profile');
  }

  const admin = await createAuthenticatedCaller(setup.userEmail);
  const assignments = await admin.decision.listPhaseReviewAssignments({
    processInstanceId,
    phaseId,
  });
  const shown = assignments.eligibleReviewers.find(
    (row) => row.participantNumber !== undefined,
  );
  if (!shown) {
    throw new Error('Expected the anonymous reviewer among the candidates');
  }

  return {
    setup,
    processInstanceId,
    phaseId,
    admin,
    reviewer,
    realName: reviewerProfile.name,
    shown,
  };
}

describe.concurrent('reviewer screens for an anonymous reviewer', () => {
  it('shows the reviewer summary row by number, under the same id, and keeps it out of a name search', async ({
    task,
    onTestFinished,
  }) => {
    const { processInstanceId, phaseId, admin, reviewer, realName, shown } =
      await createAnonymousReviewer(task.id, onTestFinished);

    const summaries = await admin.decision.listPhaseReviewerSummaries({
      processInstanceId,
      phaseId,
    });
    expect(JSON.stringify(summaries)).not.toContain(reviewer.profileId);
    expect(JSON.stringify(summaries)).not.toContain(reviewer.email);
    expect(
      summaries.items.find((item) => item.reviewer.id === shown.id)?.reviewer,
    ).toMatchObject({
      name: '',
      slug: '',
      contact: null,
      participantNumber: shown.participantNumber,
    });

    const searched = await admin.decision.listPhaseReviewerSummaries({
      processInstanceId,
      phaseId,
      search: realName,
    });
    expect(searched.items.map((item) => item.reviewer.id)).not.toContain(
      shown.id,
    );
  });

  it('shows the reviewer in the picker by number and keeps them out of a name search', async ({
    task,
    onTestFinished,
  }) => {
    const { processInstanceId, admin, reviewer, realName, shown } =
      await createAnonymousReviewer(task.id, onTestFinished);

    const picker = await admin.decision.listEligibleReviewers({
      processInstanceId,
    });
    expect(JSON.stringify(picker)).not.toContain(reviewer.profileId);
    expect(picker.items.find((row) => row.id === shown.id)).toMatchObject({
      name: '',
      avatarImageId: null,
      contact: null,
      participantNumber: shown.participantNumber,
    });

    const searched = await admin.decision.listEligibleReviewers({
      processInstanceId,
      search: realName,
    });
    expect(searched.items.map((row) => row.id)).not.toContain(shown.id);
  });

  it('opens the reviewer queue by the shown id and not by the real one', async ({
    task,
    onTestFinished,
  }) => {
    const { processInstanceId, phaseId, admin, reviewer, shown } =
      await createAnonymousReviewer(task.id, onTestFinished);

    const byShownId = await admin.decision.listReviewerAssignments({
      processInstanceId,
      phaseId,
      reviewerProfileId: shown.id,
    });
    expect(byShownId.isEligible).toBe(true);
    expect(byShownId.reviewer).toMatchObject({
      id: shown.id,
      name: '',
      contact: null,
    });

    const byRealId = await admin.decision.listReviewerAssignments({
      processInstanceId,
      phaseId,
      reviewerProfileId: reviewer.profileId,
    });
    expect(byRealId.reviewer).toBeNull();
    expect(byRealId.isEligible).toBe(false);
  });

  it('lets an anonymous admin name themself by their own real id', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, processInstanceId, admin } = await createAnonymousReviewer(
      task.id,
      onTestFinished,
    );
    const { terms, configCategories } = await seedTwoCategories(onTestFinished);
    await injectInstanceCategories(processInstanceId, configCategories);
    await setProcessVisibility({
      user: setup.user,
      input: { processInstanceId, isAnonymous: true },
    });
    const adminUser = await db.query.users.findFirst({
      where: { authUserId: setup.user.id },
      columns: { profileId: true },
    });
    if (!adminUser?.profileId) {
      throw new Error('Test setup created an admin without a profile');
    }
    await grantInstanceRole({
      instanceProfileId: setup.instance.profileId,
      authUserId: setup.user.id,
      email: setup.userEmail,
      roleName: `Admin reviewer ${setup.user.id}`,
      decisionsPermission:
        TEST_PERMISSION_BITS.READ | TEST_PERMISSION_BITS.REVIEW,
    });

    const added = await admin.decision.addCategoryReviewer({
      processInstanceId,
      taxonomyTermId: terms[0]!.id,
      reviewerProfileId: adminUser.profileId,
    });

    expect(added.reviewerProfileId).toBe(adminUser.profileId);
  });

  it('rejects the real id of an anonymous reviewer and of a member without the review role the same way', async ({
    task,
    onTestFinished,
  }) => {
    const { setup, processInstanceId, admin, reviewer } =
      await createAnonymousReviewer(task.id, onTestFinished);
    const { terms, configCategories } = await seedTwoCategories(onTestFinished);
    await injectInstanceCategories(processInstanceId, configCategories);
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const nonReviewer = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [setup.instance.profileId],
    });

    const addByRealId = (reviewerProfileId: string) =>
      admin.decision
        .addCategoryReviewer({
          processInstanceId,
          taxonomyTermId: terms[0]!.id,
          reviewerProfileId,
        })
        .then(
          () => 'added',
          (error: unknown) =>
            error instanceof Error ? error.message : String(error),
        );

    const [anonymousOutcome, nonReviewerOutcome] = await Promise.all([
      addByRealId(reviewer.profileId),
      addByRealId(nonReviewer.profileId),
    ]);

    expect(anonymousOutcome).not.toBe('added');
    expect(nonReviewerOutcome).toBe(anonymousOutcome);
  });

  it('adds and removes a category reviewer through the shown id', async ({
    task,
    onTestFinished,
  }) => {
    const { processInstanceId, admin, reviewer, shown } =
      await createAnonymousReviewer(task.id, onTestFinished);
    const { terms, configCategories } = await seedTwoCategories(onTestFinished);
    await injectInstanceCategories(processInstanceId, configCategories);
    const taxonomyTermId = terms[0]!.id;

    const added = await admin.decision.addCategoryReviewer({
      processInstanceId,
      taxonomyTermId,
      reviewerProfileId: shown.id,
    });
    expect(added.reviewerProfileId).toBe(shown.id);

    const stored = await db.query.categoryReviewers.findFirst({
      where: { id: added.id },
      columns: { reviewerProfileId: true },
    });
    expect(stored?.reviewerProfileId).toBe(reviewer.profileId);

    const listed = await admin.decision.listCategoryReviewers({
      processInstanceId,
    });
    expect(JSON.stringify(listed)).not.toContain(reviewer.profileId);
    expect(
      listed.items.find((item) => item.category.id === taxonomyTermId)
        ?.reviewers[0],
    ).toMatchObject({
      reviewerProfileId: shown.id,
      profile: { id: shown.id, name: '', avatarImageId: null },
    });

    await expect(
      admin.decision.addCategoryReviewer({
        processInstanceId,
        taxonomyTermId,
        reviewerProfileId: reviewer.profileId,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    const removed = await admin.decision.removeCategoryReviewer({
      processInstanceId,
      taxonomyTermId,
      reviewerProfileId: shown.id,
    });
    expect(removed.removed).toBe(true);
  });
});
