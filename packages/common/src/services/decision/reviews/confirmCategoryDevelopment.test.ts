import {
  TEST_PERMISSION_BITS,
  TestDecisionsDataManager,
  createCategoryReviewer,
  createDevelopPhaseSetup,
  createDevelopProposalsMember,
  createTestTaxonomyTerm,
  grantInstanceRole,
  setAnonymousParticipation,
} from '@op/common/testing';
import { Events, event } from '@op/events';
import { describe, expect, it, vi } from 'vitest';

import { NotFoundError } from '../../../utils';
import { setProcessVisibility } from '../setProcessVisibility';
import { confirmCategoryDevelopment } from './confirmCategoryDevelopment';
import { unconfirmCategoryDevelopment } from './unconfirmCategoryDevelopment';

// Each case reads the shared `event.send` spy, so the cases run in sequence.
describe('confirmCategoryDevelopment', { concurrent: false }, () => {
  it('sends one event for the assignment of a reviewer who confirms it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await createDevelopPhaseSetup({ testData });
    const { id: termA } = await createTestTaxonomyTerm({ onTestFinished });
    const reviewer = await createDevelopProposalsMember({ testData, setup });
    await createCategoryReviewer({
      processInstanceId: instanceId,
      taxonomyTermId: termA,
      reviewerProfileId: reviewer.profileId,
      phaseId: 'final',
    });

    await confirmCategoryDevelopment({
      processInstanceId: instanceId,
      taxonomyTermId: termA,
      user: reviewer.user,
    });

    expect(sentCategoryEvents(instanceId)).toEqual([
      {
        name: 'decision/category-development-confirmed',
        data: {
          processInstanceId: instanceId,
          phaseId: 'final',
          taxonomyTermId: termA,
          reviewerProfileId: reviewer.profileId,
        },
      },
    ]);
  });

  it('sends one event per assignment when an admin confirms a whole category', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await createDevelopPhaseSetup({ testData });
    const { id: termA } = await createTestTaxonomyTerm({ onTestFinished });
    const reviewers = await Promise.all([
      createDevelopProposalsMember({ testData, setup }),
      createDevelopProposalsMember({ testData, setup }),
    ]);
    await Promise.all(
      reviewers.map((reviewer) =>
        createCategoryReviewer({
          processInstanceId: instanceId,
          taxonomyTermId: termA,
          reviewerProfileId: reviewer.profileId,
          phaseId: 'final',
        }),
      ),
    );

    const result = await confirmCategoryDevelopment({
      processInstanceId: instanceId,
      taxonomyTermId: termA,
      user: setup.user,
    });

    expect(result.reviewers).toHaveLength(2);
    expect(sentAssignments(instanceId)).toEqual(
      reviewers.map((reviewer) => `${termA}:${reviewer.profileId}`).sort(),
    );
  });

  it('sends one event per assignment when a reviewer confirms all own rows', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await createDevelopPhaseSetup({ testData });
    const [{ id: termA }, { id: termB }] = await Promise.all([
      createTestTaxonomyTerm({ onTestFinished }),
      createTestTaxonomyTerm({ onTestFinished }),
    ]);
    const reviewer = await createDevelopProposalsMember({ testData, setup });
    await Promise.all(
      [termA, termB].map((taxonomyTermId) =>
        createCategoryReviewer({
          processInstanceId: instanceId,
          taxonomyTermId,
          reviewerProfileId: reviewer.profileId,
          phaseId: 'final',
        }),
      ),
    );

    await confirmCategoryDevelopment({
      processInstanceId: instanceId,
      user: reviewer.user,
    });

    expect(sentAssignments(instanceId)).toEqual(
      [termA, termB]
        .map((taxonomyTermId) => `${taxonomyTermId}:${reviewer.profileId}`)
        .sort(),
    );
  });

  it('returns the real id of an anonymous admin who confirms and unconfirms their own category', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await createDevelopPhaseSetup({ testData });
    const { id: termA } = await createTestTaxonomyTerm({ onTestFinished });
    const adminReviewer = await testData.createMemberUser({
      organization: setup.organization,
    });
    await grantInstanceRole({
      instanceProfileId: setup.instance.profileId,
      authUserId: adminReviewer.authUserId,
      email: adminReviewer.email,
      roleName: `Admin reviewer ${adminReviewer.authUserId}`,
      decisionsPermission:
        TEST_PERMISSION_BITS.READ |
        TEST_PERMISSION_BITS.ADMIN |
        TEST_PERMISSION_BITS.DEVELOP_PROPOSALS,
    });
    await createCategoryReviewer({
      processInstanceId: instanceId,
      taxonomyTermId: termA,
      reviewerProfileId: adminReviewer.profileId,
      phaseId: 'final',
    });
    await setAnonymousParticipation(instanceId);
    await setProcessVisibility({
      input: { processInstanceId: instanceId, isAnonymous: true },
      user: adminReviewer.user,
    });

    const confirmed = await confirmCategoryDevelopment({
      processInstanceId: instanceId,
      taxonomyTermId: termA,
      user: adminReviewer.user,
    });
    const unconfirmed = await unconfirmCategoryDevelopment({
      processInstanceId: instanceId,
      taxonomyTermId: termA,
      user: adminReviewer.user,
    });

    expect(confirmed.reviewers.map((row) => row.reviewerProfileId)).toEqual([
      adminReviewer.profileId,
    ]);
    expect(unconfirmed.reviewers.map((row) => row.reviewerProfileId)).toEqual([
      adminReviewer.profileId,
    ]);
  });

  it('sends no event when no row is confirmed', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await createDevelopPhaseSetup({ testData });
    const { id: termWithoutRows } = await createTestTaxonomyTerm({
      onTestFinished,
    });

    await expect(
      confirmCategoryDevelopment({
        processInstanceId: instanceId,
        taxonomyTermId: termWithoutRows,
        user: setup.user,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(sentCategoryEvents(instanceId)).toEqual([]);
  });
});

function sentCategoryEvents(processInstanceId: string) {
  return vi
    .mocked(event.send)
    .mock.calls.flatMap(([payload]) =>
      Array.isArray(payload) ? payload : [payload],
    )
    .flatMap((payload) =>
      payload.name === Events.categoryDevelopmentConfirmed.name &&
      payload.data.processInstanceId === processInstanceId
        ? [payload]
        : [],
    );
}

function sentAssignments(processInstanceId: string) {
  return sentCategoryEvents(processInstanceId)
    .map(({ data }) => `${data.taxonomyTermId}:${data.reviewerProfileId}`)
    .sort();
}
