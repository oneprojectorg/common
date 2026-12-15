import {
  TestDecisionsDataManager,
  schemaWithPipeline,
  schemaWithoutPipeline,
} from '@op/common/testing';
import { ProcessStatus, ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { listProposalsForExport } from './listProposalsForExport';

describe.concurrent('listProposalsForExport', () => {
  it('keeps only the listed non-draft proposals of the instance, in the unfiltered order', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      processSchema: schemaWithoutPipeline,
      instanceCount: 2,
      status: ProcessStatus.PUBLISHED,
      grantAccess: true,
    });
    const [instance, otherInstance] = setup.instances;
    if (!instance || !otherInstance) {
      throw new Error('Expected two instances');
    }
    const processInstanceId = instance.instance.id;

    const createSubmitted = (title: string, instanceId: string) =>
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId: instanceId,
        proposalData: { title: `${title} ${task.id}` },
        status: ProposalStatus.SUBMITTED,
      });

    const [first, second, third, otherInstanceProposal, draft] =
      await Promise.all([
        createSubmitted('First', processInstanceId),
        createSubmitted('Second', processInstanceId),
        createSubmitted('Third', processInstanceId),
        createSubmitted('Other instance', otherInstance.instance.id),
        testData.createProposal({
          userEmail: setup.userEmail,
          processInstanceId,
          proposalData: { title: `Draft ${task.id}` },
          status: ProposalStatus.DRAFT,
        }),
      ]);

    const listPicked = (proposalIds: string[]) =>
      listProposalsForExport({
        processInstanceId,
        scope: { type: 'proposals', proposalIds },
        userId: setup.user.id,
      });

    const [all, picked] = await Promise.all([
      listProposalsForExport({
        processInstanceId,
        scope: { type: 'phase', phaseId: 'submission' },
        userId: setup.user.id,
      }),
      listPicked([third.id, draft.id, first.id, otherInstanceProposal.id]),
    ]);

    const allIds = all.proposals.map((proposal) => proposal.id);
    expect([...allIds].sort()).toEqual([first.id, second.id, third.id].sort());
    expect(all.total).toBe(3);

    expect(picked.proposals.map((proposal) => proposal.id)).toEqual(
      allIds.filter((id) => id === first.id || id === third.id),
    );
    expect(picked.total).toBe(2);
    expect(picked.truncated).toBe(false);
  });

  it('keeps the proposals of the phase it names, not of the current phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      processSchema: schemaWithPipeline,
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
      grantAccess: true,
    });
    const processInstanceId = setup.instance.instance.id;

    const submitted = await Promise.all(
      ['First', 'Second', 'Third'].map((title) =>
        testData.createProposal({
          userEmail: setup.userEmail,
          processInstanceId,
          proposalData: { title: `${title} ${task.id}` },
          status: ProposalStatus.SUBMITTED,
        }),
      ),
    );
    // The pipeline keeps two of the three proposals for the review phase.
    const advanced = await testData.advancePhase({
      instanceId: processInstanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    expect(advanced).toMatchObject({ conflict: false });

    const listPhase = (phaseId: string) =>
      listProposalsForExport({
        processInstanceId,
        scope: { type: 'phase', phaseId },
        userId: setup.user.id,
      });
    const [submission, review] = await Promise.all([
      listPhase('submission'),
      listPhase('review'),
    ]);

    const submissionIds = submission.proposals.map((proposal) => proposal.id);
    expect([...submissionIds].sort()).toEqual(
      submitted.map((proposal) => proposal.id).sort(),
    );
    expect(review.total).toBe(2);
    expect(
      review.proposals.every((proposal) => submissionIds.includes(proposal.id)),
    ).toBe(true);
  });
});
