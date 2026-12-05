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
          proposalData: {
            title: `${name} ${task.id}`,
            description: `<p>The ${name} body</p>`,
          },
          status: ProposalStatus.SUBMITTED,
        }),
      ),
    );
    if (!first || !second) {
      throw new Error('Proposals were not created');
    }
    const caller = await createAuthenticatedCaller(setup.userEmail);
    await uploadProposalAttachmentForTest({
      caller,
      proposalId: first.id,
      fileName: 'budget.png',
    });

    const firstPage = await caller.decision.listProposalsWithContent({
      processInstanceId,
      proposalIds: [first.id, second.id],
      limit: 1,
    });

    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.next).not.toBeNull();

    const secondPage = await caller.decision.listProposalsWithContent({
      processInstanceId,
      proposalIds: [first.id, second.id],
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
        proposalIds: [proposal.id],
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });
});
