import {
  TestDecisionsDataManager,
  schemaWithPipeline,
  schemaWithoutPipeline,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ProcessStatus,
  ProposalStatus,
  Visibility,
  proposals,
} from '@op/db/schema';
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

  it('keeps the "All proposals" set of the whole process for the process scope', async ({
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

    const create = (title: string, status: ProposalStatus) =>
      testData.createProposal({
        userEmail: setup.userEmail,
        processInstanceId,
        proposalData: { title: `${title} ${task.id}` },
        status,
      });

    const [first, second, third, hidden, rejected, deleted, draft] =
      await Promise.all([
        create('First', ProposalStatus.SUBMITTED),
        create('Second', ProposalStatus.SUBMITTED),
        create('Third', ProposalStatus.SUBMITTED),
        create('Hidden', ProposalStatus.SUBMITTED),
        create('Rejected', ProposalStatus.REJECTED),
        create('Deleted', ProposalStatus.SUBMITTED),
        create('Draft', ProposalStatus.DRAFT),
      ]);
    // Distinct creation times make the newest-first order checkable.
    const kept = [first, second, third, hidden];
    await Promise.all([
      ...kept.map((proposal, index) =>
        db
          .update(proposals)
          .set({
            createdAt: new Date(Date.UTC(2000, 0, index + 1)).toISOString(),
          })
          .where(eq(proposals.id, proposal.id)),
      ),
      db
        .update(proposals)
        .set({ visibility: Visibility.HIDDEN })
        .where(eq(proposals.id, hidden.id)),
      db
        .update(proposals)
        .set({ deletedAt: new Date().toISOString() })
        .where(eq(proposals.id, deleted.id)),
    ]);
    // The pipeline keeps two proposals for the review phase, so at least two
    // of the submitted ones do not reach the current phase.
    const advanced = await testData.advancePhase({
      instanceId: processInstanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'review',
    });
    expect(advanced).toMatchObject({ conflict: false });

    const [processExport, currentPhaseExport] = await Promise.all([
      listProposalsForExport({
        processInstanceId,
        scope: { type: 'process' },
        userId: setup.user.id,
      }),
      listProposalsForExport({
        processInstanceId,
        scope: { type: 'phase', phaseId: 'review' },
        userId: setup.user.id,
      }),
    ]);

    const processIds = processExport.proposals.map((proposal) => proposal.id);
    expect(processIds).toEqual(kept.map((proposal) => proposal.id).reverse());
    expect(processIds).not.toContain(rejected.id);
    expect(processIds).not.toContain(deleted.id);
    expect(processIds).not.toContain(draft.id);
    expect(processExport.total).toBe(4);
    expect(processExport.truncated).toBe(false);
    expect(currentPhaseExport.total).toBeLessThan(processExport.total);
  });

  it('keeps nothing for the process scope of a process with no proposals', async ({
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

    const processExport = await listProposalsForExport({
      processInstanceId: setup.instance.instance.id,
      scope: { type: 'process' },
      userId: setup.user.id,
    });

    expect(processExport).toEqual({
      proposals: [],
      total: 0,
      truncated: false,
    });
  });
});
