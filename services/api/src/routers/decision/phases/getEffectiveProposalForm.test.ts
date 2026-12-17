import type { DecisionSchemaDefinition } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import {
  entrySchema,
  instanceFormSchema,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const developSchema = {
  ...entrySchema,
  required: ['title'],
};

const twoCollectingPhasesSchema = {
  id: 'effective-form',
  version: '1.0.0',
  name: 'Effective Form Schema',
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: {
        proposals: { submit: true },
        advancement: { method: 'manual' },
      },
    },
    {
      id: 'development',
      name: 'Development',
      rules: {
        proposals: { submit: true },
        advancement: { method: 'manual' },
      },
    },
    {
      id: 'review',
      name: 'Review',
      rules: {
        proposals: { submit: false, review: true },
        advancement: { method: 'manual' },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

async function setUp({
  task,
  onTestFinished,
  proposalTemplate,
}: {
  task: { id: string };
  onTestFinished: (fn: () => void | Promise<void>) => void;
  proposalTemplate?: Record<string, unknown>;
}) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    processSchema: twoCollectingPhasesSchema,
    proposalTemplate,
  });
  const processInstanceId = setup.instance.instance.id;

  const attachForm = async ({
    phaseId,
    name,
    schema,
  }: {
    phaseId: string;
    name: string;
    schema: Record<string, unknown>;
  }) => {
    const row = await testData.createFormSchema({
      processInstanceId,
      name,
      schema,
    });
    await testData.setPhaseFormSchemaId({
      instanceId: processInstanceId,
      phaseId,
      formSchemaId: row.id,
    });
    return row;
  };

  const caller = await createAuthenticatedCaller(setup.userEmail);
  const getForm = (phaseId: string) =>
    caller.decision.getEffectiveProposalForm({ processInstanceId, phaseId });

  return { testData, processInstanceId, attachForm, getForm };
}

describe.concurrent('getEffectiveProposalForm', () => {
  it('returns the form of the phase that collects proposals', async ({
    task,
    onTestFinished,
  }) => {
    const { attachForm, getForm } = await setUp({
      task,
      onTestFinished,
      proposalTemplate: instanceFormSchema,
    });
    const row = await attachForm({
      phaseId: 'submission',
      name: 'Entry form',
      schema: entrySchema,
    });

    expect(await getForm('submission')).toEqual({
      formSchema: {
        id: row.id,
        name: 'Entry form',
        type: 'proposal',
        schema: entrySchema,
      },
    });
  });

  it('returns the form of the nearest earlier phase for a phase with no form', async ({
    task,
    onTestFinished,
  }) => {
    const { attachForm, getForm } = await setUp({
      task,
      onTestFinished,
      proposalTemplate: instanceFormSchema,
    });
    const row = await attachForm({
      phaseId: 'submission',
      name: 'Entry form',
      schema: entrySchema,
    });

    expect(await getForm('review')).toEqual({
      formSchema: {
        id: row.id,
        name: 'Entry form',
        type: 'proposal',
        schema: entrySchema,
      },
    });
  });

  it('returns the nearer form when two earlier phases have different forms', async ({
    task,
    onTestFinished,
  }) => {
    const { attachForm, getForm } = await setUp({ task, onTestFinished });
    await attachForm({
      phaseId: 'submission',
      name: 'Entry form',
      schema: entrySchema,
    });
    const developForm = await attachForm({
      phaseId: 'development',
      name: 'Develop form',
      schema: developSchema,
    });

    expect(await getForm('review')).toEqual({
      formSchema: {
        id: developForm.id,
        name: 'Develop form',
        type: 'proposal',
        schema: developSchema,
      },
    });
  });

  it('returns the instance template without a row id when no phase has a form', async ({
    task,
    onTestFinished,
  }) => {
    const { getForm } = await setUp({
      task,
      onTestFinished,
      proposalTemplate: instanceFormSchema,
    });

    expect(await getForm('review')).toEqual({
      formSchema: {
        id: null,
        name: null,
        type: 'proposal',
        schema: instanceFormSchema,
      },
    });
  });

  it('returns no form when neither a phase nor the instance has one', async ({
    task,
    onTestFinished,
  }) => {
    const { getForm } = await setUp({ task, onTestFinished });

    expect(await getForm('review')).toEqual({ formSchema: null });
  });

  it('returns the instance template for a phase the instance does not have', async ({
    task,
    onTestFinished,
  }) => {
    const { attachForm, getForm } = await setUp({
      task,
      onTestFinished,
      proposalTemplate: instanceFormSchema,
    });
    await attachForm({
      phaseId: 'submission',
      name: 'Entry form',
      schema: entrySchema,
    });

    expect(await getForm('removed')).toEqual({
      formSchema: {
        id: null,
        name: null,
        type: 'proposal',
        schema: instanceFormSchema,
      },
    });
  });

  it('returns no form for a phase the instance does not have when no template exists', async ({
    task,
    onTestFinished,
  }) => {
    const { getForm } = await setUp({ task, onTestFinished });

    expect(await getForm('removed')).toEqual({ formSchema: null });
  });

  it('returns FORBIDDEN for a user with no access to the instance', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, processInstanceId } = await setUp({
      task,
      onTestFinished,
      proposalTemplate: instanceFormSchema,
    });
    // Another organization, so the organization fallback grants no read.
    const separateOrgSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });
    const outsider = await testData.createMemberUser({
      organization: separateOrgSetup.organization,
      instanceProfileIds: [],
    });
    const outsiderCaller = await createAuthenticatedCaller(outsider.email);

    await expect(
      outsiderCaller.decision.getEffectiveProposalForm({
        processInstanceId,
        phaseId: 'review',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });
});

describeDecisionAccessTierGating('getEffectiveProposalForm', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const caller = await callers.noJwt();

      await expectPassesAccessTierGate(
        caller.decision.getEffectiveProposalForm({
          processInstanceId: setup.instance.instance.id,
          phaseId: 'initial',
        }),
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.getEffectiveProposalForm({
          processInstanceId: setup.instance.instance.id,
          phaseId: 'initial',
        }),
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.getEffectiveProposalForm({
          processInstanceId: setup.instance.instance.id,
          phaseId: 'initial',
        }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const caller = await callers.networkJwt(setup.userEmail);

      await expectPassesAccessTierGate(
        caller.decision.getEffectiveProposalForm({
          processInstanceId: setup.instance.instance.id,
          phaseId: 'initial',
        }),
      );
    },
  ),
});
