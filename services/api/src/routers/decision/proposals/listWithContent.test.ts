import { mockCollab, textFragment } from '@op/collab/testing';
import { parseProposalData } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { uploadProposalAttachmentForTest } from '../../../test/helpers/proposalAttachmentTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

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
});
