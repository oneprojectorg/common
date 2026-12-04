import {
  TestDecisionsDataManager,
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

    const listForExport = (proposalIds?: string[]) =>
      listProposalsForExport({
        processInstanceId,
        proposalIds,
        userId: setup.user.id,
      });

    const [all, picked] = await Promise.all([
      listForExport(),
      listForExport([third.id, draft.id, first.id, otherInstanceProposal.id]),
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
});
