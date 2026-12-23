import { mockCollab, textFragment } from '@op/collab/testing';
import { type FormJsonSchema, parseProposalData } from '@op/common';
import {
  TestDecisionsDataManager,
  TestReviewsDataManager,
  createProposalReview,
} from '@op/common/testing';
import { ProposalReviewState, ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { uploadProposalAttachmentForTest } from '../../../test/helpers/proposalAttachmentTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const reviewFormSchema: FormJsonSchema = {
  type: 'object',
  properties: {
    feasible: {
      type: 'string',
      title: 'Feasible',
      'x-format': 'dropdown',
      oneOf: [
        { const: 'yes', title: 'Yes' },
        { const: 'no', title: 'No' },
      ],
    },
    topic: { type: 'string', title: 'Topic', 'x-format': 'short-text' },
  },
  'x-field-order': ['feasible', 'topic'],
};

describe.concurrent('listProposalsWithContent', () => {
  it('returns each picked proposal with its body as HTML and its attachments, one page at a time', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const processInstanceId = setup.instance.instance.id;
    const [first, second] = await Promise.all(
      ['first', 'second'].map((name) =>
        testData.createProposal({
          userEmail: setup.userEmail,
          processInstanceId,
          proposalData: { title: `${name} ${task.id}` },
          status: ProposalStatus.SUBMITTED,
        }),
      ),
    );
    if (!first || !second) {
      throw new Error('Proposals were not created');
    }
    for (const { proposal, body } of [
      { proposal: first, body: 'The first body' },
      { proposal: second, body: 'The second body' },
    ]) {
      const { collaborationDocId } = parseProposalData(proposal.proposalData);
      if (!collaborationDocId) {
        throw new Error('Proposal has no collaboration document');
      }
      mockCollab.setDocResponse(collaborationDocId, textFragment(body));
    }
    const caller = await createAuthenticatedCaller(setup.userEmail);
    await uploadProposalAttachmentForTest({
      caller,
      proposalId: first.id,
      fileName: 'budget.png',
    });

    const firstPage = await caller.decision.listProposalsWithContent({
      processInstanceId,
      scope: { type: 'proposals', proposalIds: [first.id, second.id] },
      limit: 1,
    });

    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.next).not.toBeNull();

    const secondPage = await caller.decision.listProposalsWithContent({
      processInstanceId,
      scope: { type: 'proposals', proposalIds: [first.id, second.id] },
      limit: 1,
      cursor: firstPage.next,
    });

    expect(secondPage.next).toBeNull();

    const proposals = [...firstPage.items, ...secondPage.items];
    const firstProposal = proposals.find(({ id }) => id === first.id);
    const secondProposal = proposals.find(({ id }) => id === second.id);

    expect(firstProposal?.htmlContent?.default).toContain('The first body');
    expect(secondProposal?.htmlContent?.default).toContain('The second body');
    expect(
      firstProposal?.attachments?.map(({ attachment }) => attachment?.fileName),
    ).toEqual(['budget.png']);
    expect(firstProposal?.attachments?.[0]?.attachment?.url).toBeUndefined();
    expect(secondProposal?.attachments).toEqual([]);
    expect(firstProposal?.documentContent).toBeUndefined();
  });

  it('reads the process scope as the "All proposals" set, across phases and without drafts', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const processInstanceId = setup.instance.instance.id;
    const [submitted, draft] = await Promise.all(
      [ProposalStatus.SUBMITTED, ProposalStatus.DRAFT].map((status) =>
        testData.createProposal({
          userEmail: setup.userEmail,
          processInstanceId,
          proposalData: { title: `${status} ${task.id}` },
          status,
          seedCollabDoc: true,
        }),
      ),
    );
    if (!submitted || !draft) {
      throw new Error('Proposals were not created');
    }
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const page = await caller.decision.listProposalsWithContent({
      processInstanceId,
      scope: { type: 'process' },
    });

    expect(page.items.map(({ id }) => id)).toEqual([submitted.id]);
    expect(page.next).toBeNull();
  });

  it('fails when the document of a proposal does not load', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const processInstanceId = setup.instance.instance.id;
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId,
      proposalData: { title: `Unloaded ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    const { collaborationDocId } = parseProposalData(proposal.proposalData);
    if (!collaborationDocId) {
      throw new Error('Proposal has no collaboration document');
    }
    mockCollab.setDocError(collaborationDocId, new Error('503 Unavailable'));
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.listProposalsWithContent({
        processInstanceId,
        scope: { type: 'proposals', proposalIds: [proposal.id] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('rejects a member of the decision who is not an admin', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const processInstanceId = setup.instance.instance.id;
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId,
      proposalData: { title: `Admin only ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const memberCaller = await createAuthenticatedCaller(member.email);

    await expect(
      memberCaller.decision.listProposalsWithContent({
        processInstanceId,
        scope: { type: 'proposals', proposalIds: [proposal.id] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('gives a developed proposal its sources with content, and each source its submitted reviews, with each review form sent once, only when asked', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await testData.createContext();
    const processInstanceId = context.instance.instance.id;
    await testData.setPhaseRubricForm(
      processInstanceId,
      'review',
      reviewFormSchema,
    );

    const [{ proposal: developed }, { proposal: source, assignment }] =
      await Promise.all([
        testData.createReviewAssignment({ context, title: 'Developed' }),
        testData.createReviewAssignment({ context, title: 'Source' }),
      ]);
    for (const proposal of [developed, source]) {
      const { collaborationDocId } = parseProposalData(proposal.proposalData);
      if (!collaborationDocId) {
        throw new Error('Proposal has no collaboration document');
      }
      mockCollab.setDocResponse(collaborationDocId, textFragment('Body'));
    }
    const review = await createProposalReview({
      assignmentId: assignment.id,
      state: ProposalReviewState.SUBMITTED,
      submittedAt: new Date().toISOString(),
      reviewData: {
        answers: { feasible: 'yes', topic: 'Parks' },
        rationales: { feasible: 'Costs are clear' },
      },
      overallComment: 'Well scoped',
    });
    await testData.createDevelopedEdge({
      context,
      sourceProposalId: source.id,
      targetProposalId: developed.id,
    });
    const caller = await createAuthenticatedCaller(
      context.defaultReviewer.email,
    );
    const listDeveloped = (
      include: { includeSources?: boolean; includeReviews?: boolean } = {},
    ) =>
      caller.decision.listProposalsWithContent({
        processInstanceId,
        scope: { type: 'proposals', proposalIds: [developed.id] },
        ...include,
      });

    const [withoutSources, withSources, withReviews] = await Promise.all([
      listDeveloped(),
      listDeveloped({ includeSources: true }),
      listDeveloped({ includeSources: true, includeReviews: true }),
    ]);

    expect(withoutSources.items.map(({ id }) => id)).toEqual([developed.id]);
    expect(withoutSources.items[0]?.sources).toBeUndefined();

    expect(
      withSources.items[0]?.sources?.map(({ proposal, reviews }) => ({
        id: proposal.id,
        attachments: proposal.attachments,
        documentContent: proposal.documentContent,
        reviews,
      })),
    ).toEqual([
      {
        id: source.id,
        attachments: [],
        documentContent: undefined,
        reviews: undefined,
      },
    ]);

    expect(withSources.reviewPhases).toBeUndefined();
    expect(withReviews.reviewPhases).toEqual([
      { phaseId: 'review', name: 'Review & Shortlist', reviewFormSchema },
    ]);
    expect(withReviews.items[0]?.sources?.[0]?.reviews).toEqual([
      {
        phaseId: 'review',
        review: expect.objectContaining({
          id: review.id,
          reviewData: {
            answers: { feasible: 'yes', topic: 'Parks' },
            rationales: { feasible: 'Costs are clear' },
          },
          overallComment: 'Well scoped',
        }),
      },
    ]);
  });

  it('fails when the document of a source does not load', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestReviewsDataManager(task.id, onTestFinished);
    const context = await testData.createContext();
    const processInstanceId = context.instance.instance.id;
    const [{ proposal: developed }, { proposal: source }] = await Promise.all([
      testData.createReviewAssignment({ context, title: 'Developed' }),
      testData.createReviewAssignment({ context, title: 'Source' }),
    ]);
    const developedDocId = parseProposalData(
      developed.proposalData,
    ).collaborationDocId;
    const sourceDocId = parseProposalData(
      source.proposalData,
    ).collaborationDocId;
    if (!developedDocId || !sourceDocId) {
      throw new Error('Proposal has no collaboration document');
    }
    mockCollab.setDocResponse(developedDocId, textFragment('Developed body'));
    mockCollab.setDocError(sourceDocId, new Error('503 Unavailable'));
    await testData.createDevelopedEdge({
      context,
      sourceProposalId: source.id,
      targetProposalId: developed.id,
    });
    const caller = await createAuthenticatedCaller(
      context.defaultReviewer.email,
    );

    await expect(
      caller.decision.listProposalsWithContent({
        processInstanceId,
        scope: { type: 'proposals', proposalIds: [developed.id] },
        includeSources: true,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });
});
