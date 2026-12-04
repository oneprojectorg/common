import {
  TestDecisionsDataManager,
  schemaWithoutPipeline,
} from '@op/common/testing';
import { ProcessStatus, ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { rejectProposal } from '../rejectProposal';
import { listProposalsForExport } from './listProposalsForExport';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

/**
 * An instance in `review` with three proposals carried from `submission`, a
 * proposal rejected in `submission`, a draft, and a submitted proposal in a
 * second instance.
 */
const createExportSetup = async ({
  task,
  onTestFinished,
}: {
  task: { id: string };
  onTestFinished: OnTestFinished;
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

  const createSubmitted = (title: string, instanceId = processInstanceId) =>
    testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: `${title} ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });

  const [first, second, third, rejected, otherInstanceProposal] =
    await Promise.all([
      createSubmitted('First'),
      createSubmitted('Second'),
      createSubmitted('Third'),
      createSubmitted('Rejected'),
      createSubmitted('Other instance', otherInstance.instance.id),
    ]);
  await rejectProposal({ proposalId: rejected.id, user: setup.user });

  await testData.advancePhase({
    instanceId: processInstanceId,
    fromPhaseId: 'submission',
    toPhaseId: 'review',
  });

  const draft = await testData.createProposal({
    userEmail: setup.userEmail,
    processInstanceId,
    proposalData: { title: `Draft ${task.id}` },
  });

  const listForExport = (proposalIds?: string[]) =>
    listProposalsForExport({
      processInstanceId,
      userId: setup.user.id,
      proposalIds,
    });

  return {
    listForExport,
    first,
    second,
    third,
    rejected,
    draft,
    otherInstanceProposal,
  };
};

describe.concurrent('listProposalsForExport', () => {
  it('writes every non-draft proposal of the current phase when no ids are given', async ({
    task,
    onTestFinished,
  }) => {
    const { listForExport, first, second, third } = await createExportSetup({
      task,
      onTestFinished,
    });

    const result = await listForExport();

    expect(result.proposals.map((proposal) => proposal.id).sort()).toEqual(
      [first.id, second.id, third.id].sort(),
    );
    expect(result.total).toBe(3);
    expect(result.truncated).toBe(false);
  });

  it('keeps only the listed proposals of the current phase, in the unfiltered order, and leaves out a draft, a proposal of another phase and one of another instance', async ({
    task,
    onTestFinished,
  }) => {
    const {
      listForExport,
      first,
      third,
      rejected,
      draft,
      otherInstanceProposal,
    } = await createExportSetup({ task, onTestFinished });

    const [all, picked, outside] = await Promise.all([
      listForExport(),
      listForExport([third.id, first.id]),
      listForExport([
        first.id,
        rejected.id,
        draft.id,
        otherInstanceProposal.id,
      ]),
    ]);

    expect(picked.proposals.map((proposal) => proposal.id)).toEqual(
      all.proposals
        .map((proposal) => proposal.id)
        .filter((id) => id === first.id || id === third.id),
    );
    expect(picked.total).toBe(2);
    expect(picked.truncated).toBe(false);

    expect(outside.proposals.map((proposal) => proposal.id)).toEqual([
      first.id,
    ]);
    expect(outside.total).toBe(1);
  });
});
