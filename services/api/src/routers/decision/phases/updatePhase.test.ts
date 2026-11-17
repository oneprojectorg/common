import { Channels, type PhaseData } from '@op/common';
import {
  TestDecisionsDataManager,
  dateAdvancementSchema,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { ProcessStatus, processPhases } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  PHASE_NAME,
  createUnauthenticatedCaller,
  loadPhaseRows,
  loadTransitionLinks,
  setupDraftDecisionWithPastPhases,
  setupPhase,
  setupPublishedDateDecision,
  setupPublishedDecisionAtThirdPhase,
} from '../../../test/helpers/phaseTestUtils';
import {
  createAuthenticatedCaller,
  createChannelRecordingCaller,
} from '../../../test/supabase-utils';

describe.concurrent('updatePhase', () => {
  it('broadcasts on the decision instance channel', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminEmail } = await setupPhase(task, onTestFinished);
    const { caller, mutationChannels } =
      await createChannelRecordingCaller(adminEmail);

    await caller.decision.updatePhase({
      phaseId: phase.id,
      name: 'Final Review',
    });

    expect(mutationChannels).toEqual([
      Channels.decisionInstance(phase.processInstanceId),
    ]);
  });

  it('broadcasts nothing when the update is refused', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, createMemberEmail } = await setupPhase(task, onTestFinished);
    const { caller, mutationChannels } = await createChannelRecordingCaller(
      await createMemberEmail(),
    );

    await expect(
      caller.decision.updatePhase({ phaseId: phase.id, name: 'Final Review' }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    expect(mutationChannels).toEqual([]);
  });

  it('renames the phase and keeps the slug and data', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      name: 'Final Review',
    });

    expect(result).toEqual({
      id: phase.id,
      profileId: phase.profileId,
      name: 'Final Review',
      slug: phase.slug,
      data: {},
    });
  });

  it('merges data into what is stored and keeps the name', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { description: 'Pitch an idea', headline: 'Submit' },
    });
    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { endDate: '2026-12-01T00:00:00.000Z' },
    });

    expect(result).toMatchObject({
      name: PHASE_NAME,
      data: {
        description: 'Pitch an idea',
        headline: 'Submit',
        endDate: '2026-12-01T00:00:00.000Z',
      },
    });
  });

  it('clears a field set to null and keeps the rest', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { description: 'Pitch an idea', headline: 'Submit' },
    });
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { headline: null },
    });

    await expectPhase(phase, {
      name: PHASE_NAME,
      data: { description: 'Pitch an idea' },
    });
  });

  it('sets a rubric template and clears it with the headline', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: {
        description: 'Pitch an idea',
        headline: 'Submit',
        rubricTemplate: RUBRIC_TEMPLATE,
      },
    });
    expect(result.data.rubricTemplate).toEqual(RUBRIC_TEMPLATE);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { headline: null, rubricTemplate: null },
    });

    await expectPhase(phase, {
      name: PHASE_NAME,
      data: { description: 'Pitch an idea' },
    });
  });

  it('rejects a rubric template that is not a valid JSON Schema', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rubricTemplate: notASchema() },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expectPhase(phase, UNCHANGED);
  });

  it('keeps every field when updates to different fields run at once', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await Promise.all([
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { description: 'Pitch an idea' },
      }),
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { headline: 'Submit' },
      }),
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { endDate: '2026-12-01T00:00:00.000Z' },
      }),
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        name: 'Final Review',
      }),
    ]);

    await expectPhase(phase, {
      name: 'Final Review',
      data: {
        description: 'Pitch an idea',
        headline: 'Submit',
        endDate: '2026-12-01T00:00:00.000Z',
      },
    });
  });

  it('sets a proposal template and clears it with null', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: {
        description: 'Pitch an idea',
        proposalTemplate: PROPOSAL_TEMPLATE,
      },
    });
    expect(result.data.proposalTemplate).toEqual(PROPOSAL_TEMPLATE);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { proposalTemplate: null },
    });

    await expectPhase(phase, {
      name: PHASE_NAME,
      data: { description: 'Pitch an idea' },
    });
  });

  it('rejects a proposal template that is not a valid JSON Schema', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { proposalTemplate: notASchema() },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expectPhase(phase, UNCHANGED);
  });

  it('updates the name and data together', async ({ task, onTestFinished }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      name: 'Final Review',
      data: { description: 'Pitch an idea' },
    });

    await expectPhase(phase, {
      name: 'Final Review',
      data: { description: 'Pitch an idea' },
    });
  });

  it('rejects a member without decisions ADMIN', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, createMemberCaller } = await setupPhase(
      task,
      onTestFinished,
    );
    const caller = await createMemberCaller();

    await expect(
      caller.decision.updatePhase({
        phaseId: phase.id,
        name: 'Nope',
        data: { description: 'Hijacked' },
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    await expectPhase(phase, UNCHANGED);
  });

  it('rejects a member without decisions ADMIN before checking their schema', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, createMemberCaller } = await setupPhase(
      task,
      onTestFinished,
    );
    const caller = await createMemberCaller();

    await expect(
      caller.decision.updatePhase({
        phaseId: phase.id,
        data: { settingsSchema: notASchema() },
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    await expectPhase(phase, UNCHANGED);
  });

  it('rejects the admin of a different decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, createOtherDecisionAdminCaller } = await setupPhase(
      task,
      onTestFinished,
    );
    const caller = await createOtherDecisionAdminCaller();

    await expect(
      caller.decision.updatePhase({
        phaseId: phase.id,
        name: 'Nope',
        data: { description: 'Hijacked' },
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    await expectPhase(phase, UNCHANGED);
  });

  it('rejects a user with no access to the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, createOutsiderCaller } = await setupPhase(
      task,
      onTestFinished,
    );
    const caller = await createOutsiderCaller();

    await expect(
      caller.decision.updatePhase({ phaseId: phase.id, name: 'Nope' }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    await expectPhase(phase, UNCHANGED);
  });

  it('returns not found for an unknown phase', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller } = await setupPhase(task, onTestFinished);

    await expect(
      adminCaller.decision.updatePhase({ phaseId: randomUUID(), name: 'X' }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('rejects bad input', async ({ task, onTestFinished }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    const badInputs = [
      { phaseId: phase.id },
      { phaseId: phase.id, name: '  ' },
      { phaseId: phase.id, data: { startDate: 'tomorrow' } },
      { phaseId: 'not-a-uuid', name: 'X' },
    ];

    for (const input of badInputs) {
      await expect(
        adminCaller.decision.updatePhase(input),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }

    await expectPhase(phase, UNCHANGED);
  });

  it('checks new settings against the stored settings schema', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { settingsSchema: BUDGET_SCHEMA, settings: { budget: 100 } },
    });

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { settings: { budget: 250 } },
    });
    expect(result.data).toEqual({
      settingsSchema: BUDGET_SCHEMA,
      settings: { budget: 250 },
    });

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        name: 'Renamed',
        data: { settings: { budget: -1 } },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expectPhase(phase, {
      name: PHASE_NAME,
      data: { settingsSchema: BUDGET_SCHEMA, settings: { budget: 250 } },
    });
  });

  it('rejects a new settings schema the stored settings break', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { settingsSchema: BUDGET_SCHEMA, settings: { budget: 100 } },
    });

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: {
          settingsSchema: { ...BUDGET_SCHEMA, required: ['maxVotesPerMember'] },
        },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expectPhase(phase, {
      name: PHASE_NAME,
      data: { settingsSchema: BUDGET_SCHEMA, settings: { budget: 100 } },
    });
  });

  it('accepts a new settings schema the stored settings satisfy', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { settingsSchema: BUDGET_SCHEMA, settings: { budget: 100 } },
    });
    const looserSchema = {
      type: 'object' as const,
      properties: { budget: { type: 'number' as const } },
    };

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { settingsSchema: looserSchema },
    });

    expect(result.data).toEqual({
      settingsSchema: looserSchema,
      settings: { budget: 100 },
    });
  });

  it('accepts a settings schema on a phase with no settings', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { settingsSchema: BUDGET_SCHEMA },
    });

    expect(result.data).toEqual({ settingsSchema: BUDGET_SCHEMA });
  });

  it('rejects a settings schema that is not a valid JSON Schema', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { settingsSchema: notASchema() },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expectPhase(phase, UNCHANGED);
  });

  it('rejects settings when no schema is stored or sent', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { settings: { budget: 100 } },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expectPhase(phase, UNCHANGED);
  });

  it('still edits a converted phase that holds settings without a schema', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    await db
      .update(processPhases)
      .set({ data: { settings: { budget: 100 } } })
      .where(eq(processPhases.id, phase.id));

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { description: 'Pitch an idea' },
    });

    expect(result.data).toEqual({
      settings: { budget: 100 },
      description: 'Pitch an idea',
    });
  });

  it('checks the settings of a converted phase once they are touched', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    const converted = { name: PHASE_NAME, data: { settings: { budget: -1 } } };
    await db
      .update(processPhases)
      .set({ data: converted.data })
      .where(eq(processPhases.id, phase.id));

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { settingsSchema: BUDGET_SCHEMA },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { settings: { budget: 5 } },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    await expectPhase(phase, converted);
  });

  it('returns a converted phase whose stored headline is blank', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    await db
      .update(processPhases)
      .set({ data: { headline: '  ' } })
      .where(eq(processPhases.id, phase.id));

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { description: 'Pitch an idea' },
    });

    expect(result.data).toEqual({ description: 'Pitch an idea' });
  });

  it('returns a stored pipeline with every block field intact', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    const selectionPipeline = {
      version: '1.0.0',
      blocks: [
        {
          id: 'funded',
          type: 'filter' as const,
          condition: {
            operator: 'greaterThan' as const,
            left: { field: 'voteData.approvalRate' },
            right: { value: 0.5 },
          },
        },
      ],
    };

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { selectionPipeline },
    });

    expect(result.data).toEqual({ selectionPipeline });
  });

  it('sets and clears advancement approval in data', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    const flagged = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: {
        rules: { advancement: { method: 'manual', needsApproval: true } },
      },
    });
    expect(flagged.data).toEqual({
      rules: { advancement: { method: 'manual', needsApproval: true } },
    });

    const cleared = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: {
        rules: { advancement: { method: 'manual', needsApproval: false } },
      },
    });
    expect(cleared.data).toEqual({
      rules: { advancement: { method: 'manual', needsApproval: false } },
    });
  });

  it('requires authentication', async () => {
    const caller = await createUnauthenticatedCaller();

    await expect(
      caller.decision.updatePhase({ phaseId: randomUUID(), name: 'X' }),
    ).rejects.toMatchObject({
      cause: { name: 'AccessTierError', callerTier: 'none' },
    });
  });

  it('reschedules the transition when a published phase gets a new end date', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      processSchema: dateAdvancementSchema,
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    const caller = await createAuthenticatedCaller(setup.userEmail);
    await caller.decision.updateDecisionInstance({
      instanceId,
      status: ProcessStatus.PUBLISHED,
    });
    const [initial, final] = await loadPhaseRows(instanceId);
    if (!initial || !final) {
      throw new Error('Expected the template phase rows');
    }

    const endDate = new Date(
      Date.now() + 3 * 24 * 60 * 60 * 1000,
    ).toISOString();
    await caller.decision.updatePhase({
      phaseId: initial.id,
      data: { endDate },
    });

    expect(await loadTransitionLinks(instanceId)).toEqual([
      {
        fromStateId: 'initial',
        toStateId: 'final',
        fromPhaseId: initial.id,
        toPhaseId: final.id,
        scheduledDate: endDate,
      },
    ]);
  });

  it('creates no transitions for a draft decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      processSchema: dateAdvancementSchema,
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    const caller = await createAuthenticatedCaller(setup.userEmail);
    const [initial] = await loadPhaseRows(instanceId);
    if (!initial) {
      throw new Error('Expected the template phase rows');
    }
    const endDate = new Date(
      Date.now() + 3 * 24 * 60 * 60 * 1000,
    ).toISOString();

    await caller.decision.updatePhase({
      phaseId: initial.id,
      data: { endDate },
    });

    const [updated] = await loadPhaseRows(instanceId);
    expect(updated?.data.endDate).toBe(endDate);
    expect(await loadTransitionLinks(instanceId)).toEqual([]);
  });

  it('keeps the scheduled dates when a published phase is renamed', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, initial } =
      await setupPublishedDateDecision(task, onTestFinished);
    const before = await loadTransitionLinks(instanceId);
    expect(before).toHaveLength(1);

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      name: 'Renamed',
    });

    await expectPhase(initial, {
      name: 'Renamed',
      data: initial.data,
    });
    expect(await loadTransitionLinks(instanceId)).toEqual(before);
  });

  it('refuses a new end date on a phase the decision has left', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows } =
      await setupPublishedDecisionAtThirdPhase(task, onTestFinished);
    const linksBefore = await loadTransitionLinks(instanceId);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: rows.review.id,
        data: { endDate: new Date().toISOString() },
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ValidationError',
        message:
          'Only the name and text of the past phase "Review" can be edited',
      },
    });

    await expectPhase(rows.review, {
      name: rows.review.name,
      data: rows.review.data,
    });
    expect(await loadTransitionLinks(instanceId)).toEqual(linksBefore);
  });

  it('edits the name and text of a past phase and the end date of the current one', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, rows } = await setupPublishedDecisionAtThirdPhase(
      task,
      onTestFinished,
    );
    const endDate = new Date(
      Date.now() + 30 * 24 * 60 * 60 * 1000,
    ).toISOString();

    await adminCaller.decision.updatePhase({
      phaseId: rows.review.id,
      name: 'Shortlist',
      data: { description: 'Narrow the field' },
    });
    await adminCaller.decision.updatePhase({
      phaseId: rows.voting.id,
      data: { endDate },
    });

    await expectPhase(rows.review, {
      name: 'Shortlist',
      data: { ...rows.review.data, description: 'Narrow the field' },
    });
    await expectPhase(rows.voting, {
      name: rows.voting.name,
      data: { ...rows.voting.data, endDate },
    });
  });

  it('refuses a new start date on the current phase', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, rows } = await setupPublishedDecisionAtThirdPhase(
      task,
      onTestFinished,
    );

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: rows.voting.id,
        data: { startDate: new Date(Date.now() - DAY_MS).toISOString() },
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ValidationError',
        message: 'The start date of the current phase cannot be changed',
      },
    });

    await expectPhase(rows.voting, {
      name: rows.voting.name,
      data: rows.voting.data,
    });
  });

  it('edits a phase the decision has left while it is a draft', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, rows } = await setupDraftDecisionWithPastPhases(
      task,
      onTestFinished,
    );

    await adminCaller.decision.updatePhase({
      phaseId: rows.review.id,
      name: 'Shortlist',
      data: { description: 'Pick the best' },
    });

    await expectPhase(rows.review, {
      name: 'Shortlist',
      data: { ...rows.review.data, description: 'Pick the best' },
    });
  });

  it('refuses an update that leaves a published date-advanced phase with no end date', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, initial } =
      await setupPublishedDateDecision(task, onTestFinished);
    const { endDate: _endDate, ...data } = initial.data;
    await db
      .update(processPhases)
      .set({ data })
      .where(eq(processPhases.id, initial.id));
    const before = await loadTransitionLinks(instanceId);
    expect(before).toHaveLength(1);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: initial.id,
        name: 'Refused',
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    await expectPhase(initial, { name: initial.name, data });
    expect(await loadTransitionLinks(instanceId)).toEqual(before);
  });
});

const UNCHANGED = { name: PHASE_NAME, data: {} };

const BUDGET_SCHEMA = {
  type: 'object' as const,
  properties: { budget: { type: 'number' as const, minimum: 0 } },
};

const RUBRIC_TEMPLATE = {
  type: 'object' as const,
  properties: {
    score: { type: 'integer' as const, minimum: 1, maximum: 5 },
  },
};

const PROPOSAL_TEMPLATE = {
  type: 'object' as const,
  properties: { budget: { type: 'number' as const, minimum: 0 } },
};

// Ajv's meta-schema rejects a negative minLength. A fresh object per call:
// Ajv caches a schema object before checking it, so a reused one passes.
const notASchema = () => ({ type: 'string' as const, minLength: -1 });

const expectPhase = async (
  phase: { id: string; profileId: string },
  expected: { name: string; data: PhaseData },
) => {
  const [profile, row] = await Promise.all([
    db.query.profiles.findFirst({
      where: { id: phase.profileId },
      columns: { name: true },
    }),
    db.query.processPhases.findFirst({
      where: { id: phase.id },
      columns: { data: true },
    }),
  ]);
  expect(profile?.name).toBe(expected.name);
  expect(row?.data).toEqual(expected.data);
};
