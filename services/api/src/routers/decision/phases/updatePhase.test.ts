import {
  Channels,
  type PhaseData,
  type FormJsonSchema,
  buildCategorySchema,
} from '@op/common';
import {
  PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH,
  RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH,
} from '@op/common/client';
import {
  TestDecisionsDataManager,
  dateAdvancementSchema,
} from '@op/common/testing';
import { db, eq, ilike } from '@op/db/client';
import {
  ProcessPhaseFormSchemaType,
  ProcessStatus,
  ProposalStatus,
  processPhaseFormSchemas,
  processPhases,
  taxonomyTerms,
} from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { seedProposalTaxonomy } from '../../../test/helpers/categoryTestUtils';
import {
  entrySchema,
  insertFormSchema,
  insertPhaseFormLink,
  instanceFormSchema,
  loadPhaseFormLinks,
  seedCollabFragments,
  setCurrentPhaseFormSchema,
  setStalePhaseFormKey,
  setStalePhaseRubric,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  DAY_MS,
  PHASE_NAME,
  createUnauthenticatedCaller,
  loadInstancePhases,
  loadPhaseRows,
  loadTransitionLinks,
  setupPhase,
  setupPublishedDateDecision,
  setupPublishedDecisionAtThirdPhase,
} from '../../../test/helpers/phaseTestUtils';
import {
  createAuthenticatedCaller,
  createChannelRecordingCaller,
} from '../../../test/supabase-utils';

const REVIEW_FORM_SCHEMA = {
  type: 'object' as const,
  properties: {
    score: { type: 'integer' as const, minimum: 1, maximum: 5 },
  },
};

const CHANGED_REVIEW_FORM_SCHEMA = {
  type: 'object' as const,
  properties: {
    score: { type: 'integer' as const, minimum: 1, maximum: 10 },
  },
};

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

  it('saves the invite-only flag on its own and returns it with the phases of the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { description: 'Pitch an idea' },
    });

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: true },
    });

    expect(result.data).toMatchObject({
      description: 'Pitch an idea',
      inviteOnly: true,
    });

    const instance = await db.query.processInstances.findFirst({
      where: { id: phase.processInstanceId },
      columns: {},
      with: { profile: { columns: { slug: true } } },
    });
    const slug = instance?.profile?.slug;
    if (!slug) {
      throw new Error('Fixture decision has no profile');
    }
    const readPhase = async () =>
      (
        await adminCaller.decision.getDecisionBySlug({ slug })
      ).processInstance.phases.find(({ id }) => id === phase.id);

    expect(await readPhase()).toMatchObject({ inviteOnly: true });

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: false },
    });

    expect(await readPhase()).toMatchObject({
      description: 'Pitch an idea',
      inviteOnly: false,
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

  it('drops a sent rubricTemplate: no form row, no review link and no rubric in the phase data', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    // In a variable: the input type no longer has this key.
    const data = {
      description: 'Pitch an idea',
      rubricTemplate: REVIEW_FORM_SCHEMA,
    };
    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data,
    });

    expect(result.data).not.toHaveProperty('rubricTemplate');
    expect(await loadPhaseFormLinks(phase.id)).toEqual([]);
    expect(await loadFormRows(phase.processInstanceId)).toEqual([]);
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
        data: { formSchemas: [{ type: 'review', schema: notASchema() }] },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expectPhase(phase, UNCHANGED);
  });

  it('caps field descriptions at 500 on a proposal form and 250 on a rubric', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    const form = (description: string): FormJsonSchema => ({
      type: 'object',
      required: ['title'],
      'x-field-order': ['title'],
      properties: {
        title: {
          type: 'string',
          title: 'Title',
          'x-format': 'short-text',
          description,
        },
      },
    });

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: {
          formSchemas: [
            {
              type: 'proposal',
              schema: form(
                'a'.repeat(PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH + 1),
              ),
            },
          ],
        },
      }),
    ).rejects.toThrow(/field \\?"Title\\?" is longer than 500 characters/);
    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: {
          formSchemas: [
            {
              type: 'review',
              schema: form(
                'a'.repeat(RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH + 1),
              ),
            },
          ],
        },
      }),
    ).rejects.toThrow(/field \\?"Title\\?" is longer than 250 characters/);
    await expectPhase(phase, UNCHANGED);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: {
        formSchemas: [
          {
            type: 'proposal',
            schema: form('a'.repeat(PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH)),
          },
          {
            type: 'review',
            schema: form('a'.repeat(RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH)),
          },
        ],
      },
    });
    expect(await loadPhaseFormLinks(phase.id)).toHaveLength(2);
  });

  it('rejects an end date before the start date', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { startDate: DAY_2, endDate: DAY_1 },
      }),
    ).rejects.toMatchObject(ENDS_BEFORE_START);
    await expectPhase(phase, UNCHANGED);
  });

  it('rejects an end date that lands before the stored start date', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { startDate: DAY_2 },
    });
    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { endDate: DAY_1 },
      }),
    ).rejects.toMatchObject(ENDS_BEFORE_START);
    await expectPhase(phase, { name: PHASE_NAME, data: { startDate: DAY_2 } });
  });

  it('accepts a phase that starts and ends on the same day', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { startDate: DAY_1, endDate: DAY_1 },
    });

    await expectPhase(phase, {
      name: PHASE_NAME,
      data: { startDate: DAY_1, endDate: DAY_1 },
    });
  });

  it('rejects a start date that lands after the stored end date', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { endDate: DAY_1 },
    });
    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { startDate: DAY_2 },
      }),
    ).rejects.toMatchObject(ENDS_BEFORE_START);
    await expectPhase(phase, { name: PHASE_NAME, data: { endDate: DAY_1 } });
  });

  it('keeps the name when the dates sent with it are reversed', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        name: 'Final Review',
        data: { startDate: DAY_2, endDate: DAY_1 },
      }),
    ).rejects.toMatchObject(ENDS_BEFORE_START);
    await expectPhase(phase, UNCHANGED);
  });

  it('still edits a phase whose stored dates are already reversed', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    await db
      .update(processPhases)
      .set({ data: { startDate: DAY_2, endDate: DAY_1 } })
      .where(eq(processPhases.id, phase.id));

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { headline: 'Pitch an idea' },
    });

    expect(result.data).toEqual({
      startDate: DAY_2,
      endDate: DAY_1,
      headline: 'Pitch an idea',
    });

    const resent = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: {
        startDate: DAY_2,
        endDate: DAY_1,
        description: 'Unchanged dates',
      },
    });

    expect(resent.data).toMatchObject({ description: 'Unchanged dates' });
  });

  it('still edits a reversed phase when its dates are resent in another format', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    await db
      .update(processPhases)
      .set({ data: { startDate: DAY_2, endDate: DAY_1 } })
      .where(eq(processPhases.id, phase.id));

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: {
        startDate: '2026-12-02T00:00:00Z',
        endDate: '2026-12-01T00:00:00+00:00',
        description: 'Same instants',
      },
    });

    expect(result.data).toMatchObject({ description: 'Same instants' });
  });

  it('rejects moving one date of a reversed phase when it stays reversed', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);
    await db
      .update(processPhases)
      .set({ data: { startDate: DAY_2, endDate: DAY_1 } })
      .where(eq(processPhases.id, phase.id));

    await expect(
      adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { endDate: DAY_0 },
      }),
    ).rejects.toMatchObject(ENDS_BEFORE_START);
    await expectPhase(phase, {
      name: PHASE_NAME,
      data: { startDate: DAY_2, endDate: DAY_1 },
    });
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

  it('drops a sent proposal template instead of storing it on the phase', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    // In a variable: the input type no longer has this key.
    const data = {
      description: 'Pitch an idea',
      proposalTemplate: PROPOSAL_TEMPLATE,
    };
    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data,
    });
    expect(result.data).not.toHaveProperty('proposalTemplate');

    await expectPhase(phase, {
      name: PHASE_NAME,
      data: { description: 'Pitch an idea' },
    });
  });

  it('creates a taxonomy term for each category the phase form offers', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, initial } = await setupDecision(task, onTestFinished);
    const parks = await createCategoryLabel(onTestFinished);
    const roads = await createCategoryLabel(onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: {
        formSchemas: [{ type: 'proposal', schema: categoryForm(parks, roads) }],
      },
    });

    expect(await countTerms(parks)).toBe(1);
    expect(await countTerms(roads)).toBe(1);
  });

  it('creates no second term for a category label that already has one', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, initial } = await setupDecision(task, onTestFinished);
    const label = await createCategoryLabel(onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: {
        formSchemas: [{ type: 'proposal', schema: categoryForm(label) }],
      },
    });
    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: {
        formSchemas: [
          {
            type: 'proposal',
            id: await loadFormSchemaId(initial.id),
            schema: categoryForm(` ${label.toUpperCase()} `),
          },
        ],
      },
    });

    expect(await countTerms(label)).toBe(1);
  });

  it('creates no term for choices outside a category field', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, initial } = await setupDecision(task, onTestFinished);
    const label = await createCategoryLabel(onTestFinished);

    await adminCaller.decision.updatePhase({
      phaseId: initial.id,
      data: {
        formSchemas: [
          {
            type: 'proposal',
            schema: {
              ...entrySchema,
              properties: {
                ...entrySchema.properties,
                area: buildCategorySchema([label]),
              },
            },
          },
        ],
      },
    });

    expect(await countTerms(label)).toBe(0);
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

  it('sets how a results phase shows its results', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller } = await setupPhase(task, onTestFinished);

    const result = await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { rules: { results: { display: 'titles' } } },
    });

    expect(result.data).toEqual({
      rules: { results: { display: 'titles' } },
    });
  });

  describe('rulesPatch', () => {
    it('keeps both rules when saves of different rules run at once', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);

      await Promise.all([
        adminCaller.decision.updatePhase({
          phaseId: phase.id,
          data: { rulesPatch: { proposals: { defaults: { hidden: true } } } },
        }),
        adminCaller.decision.updatePhase({
          phaseId: phase.id,
          data: { rulesPatch: { proposals: { edit: true } } },
        }),
        adminCaller.decision.updatePhase({
          phaseId: phase.id,
          data: { rulesPatch: { voting: { submit: true } } },
        }),
      ]);

      await expectPhase(phase, {
        name: PHASE_NAME,
        data: {
          rules: {
            proposals: { edit: true, defaults: { hidden: true } },
            voting: { submit: true },
          },
        },
      });
    });

    it('keeps rules saved earlier that a later save does not name', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rules: { proposals: { submit: true } } },
      });

      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { proposals: { defaults: { hidden: true } } } },
      });
      const stale = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { proposals: { edit: true } } },
      });

      expect(stale.data.rules).toEqual({
        proposals: { submit: true, edit: true, defaults: { hidden: true } },
      });
    });

    it('removes rules sent as null and drops a section they empty', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: {
          rules: {
            voting: {
              submit: true,
              maxVotesPerMember: 3,
              enrolment: { attestation: 'I live here', boundary: true },
            },
            reviews: { openReviews: true },
          },
        },
      });

      const result = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: {
          rulesPatch: {
            voting: { maxVotesPerMember: null, enrolment: null },
            reviews: { openReviews: null },
          },
        },
      });

      expect(result.data.rules).toEqual({ voting: { submit: true } });
      await expectPhase(phase, {
        name: PHASE_NAME,
        data: { rules: { voting: { submit: true } } },
      });
    });

    it('leaves the rules alone on a save that sends none', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { proposals: { submit: true } } },
      });

      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { inviteOnly: true, rulesPatch: {} },
      });

      await expectPhase(phase, {
        name: PHASE_NAME,
        data: { inviteOnly: true, rules: { proposals: { submit: true } } },
      });
    });

    it('refuses advancement rules left without a method', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: phase.id,
          data: {
            rulesPatch: {
              advancement: { endDate: '2026-12-01T00:00:00.000Z' },
            },
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
      await expectPhase(phase, UNCHANGED);
    });

    it('rejects a rule patch with a value the rule does not take', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);

      for (const rulesPatch of [
        { voting: { maxVotesPerMember: 0 } },
        { voting: { voterCostField: '  ' } },
      ]) {
        await expect(
          adminCaller.decision.updatePhase({
            phaseId: phase.id,
            data: { rulesPatch },
          }),
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
      }
      await expectPhase(phase, UNCHANGED);
    });

    it('refuses rules and rulesPatch in one save', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: phase.id,
          data: {
            rules: { proposals: { submit: true } },
            rulesPatch: { proposals: { edit: true } },
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
      await expectPhase(phase, UNCHANGED);
    });
  });

  describe('ranked voting', () => {
    const passAll = { version: '1.0.0', blocks: [] };
    const RANKED_CHOICE_BLOCKS = ['rank-points', 'sort-by-rank-points'];
    const blockIds = (data: PhaseData) =>
      data.selectionPipeline?.blocks.map((block) => block.id);

    it('attaches the pipeline that counts the ranks and removes it with the rule', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { voting: { submit: true } } },
      });

      const ranked = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { voting: { ranked: true } } },
      });

      expect(ranked.data.rules).toEqual({
        voting: { submit: true, ranked: true },
      });
      expect(blockIds(ranked.data)).toEqual(RANKED_CHOICE_BLOCKS);

      const capped = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { voting: { maxVotesPerMember: 3 } } },
      });

      expect(blockIds(capped.data)).toEqual(RANKED_CHOICE_BLOCKS);

      const simple = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { voting: { ranked: null } } },
      });

      expect(simple.data).toEqual({
        rules: { voting: { submit: true, maxVotesPerMember: 3 } },
      });
    });

    it('keeps a pipeline the phase already has when ranked voting turns on and off', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { selectionPipeline: passAll },
      });

      const ranked = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { voting: { ranked: true } } },
      });
      const simple = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { voting: { ranked: null } } },
      });

      expect(ranked.data.selectionPipeline).toEqual(passAll);
      expect(simple.data.selectionPipeline).toEqual(passAll);
    });

    it('follows the ranked rule when a save replaces the rules whole', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);

      const ranked = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rules: { voting: { submit: true, ranked: true } } },
      });
      const simple = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rules: { voting: { submit: true } } },
      });

      expect(blockIds(ranked.data)).toEqual(RANKED_CHOICE_BLOCKS);
      expect(simple.data).toEqual({ rules: { voting: { submit: true } } });
    });

    it('stores the pipeline sent with the save that turns ranked voting on or off', async ({
      task,
      onTestFinished,
    }) => {
      const { phase, adminCaller } = await setupPhase(task, onTestFinished);
      await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: { rulesPatch: { voting: { ranked: true } } },
      });

      const simple = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: {
          rulesPatch: { voting: { ranked: null } },
          selectionPipeline: passAll,
        },
      });
      const filter = { ...passAll, version: '1.0.1' };
      const ranked = await adminCaller.decision.updatePhase({
        phaseId: phase.id,
        data: {
          rulesPatch: { voting: { ranked: true } },
          selectionPipeline: filter,
        },
      });

      expect(simple.data.selectionPipeline).toEqual(passAll);
      expect(ranked.data.selectionPipeline).toEqual(filter);
    });
  });

  describe('voter budget', () => {
    const titleOnly: FormJsonSchema = {
      type: 'object',
      properties: { title: { type: 'string' } },
    };
    const pricedBudget: FormJsonSchema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        budget: { type: 'object', 'x-format': 'money' },
      },
    };

    const pricedForm: FormJsonSchema = {
      ...pricedBudget,
      required: ['title'],
    };

    const budgetRules = {
      rules: { voting: { submit: true, voterBudget: 5000 } },
    };

    it('saves a voter budget the proposal template prices', async ({
      task,
      onTestFinished,
    }) => {
      const { initial, adminCaller } = await setupDecision(
        task,
        onTestFinished,
        {
          proposalTemplate: pricedBudget,
        },
      );

      const result = await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: budgetRules,
      });

      expect(result.data.rules?.voting).toEqual({
        submit: true,
        voterBudget: 5000,
      });
    });

    it("saves a voter budget the phase's own form prices", async ({
      task,
      onTestFinished,
    }) => {
      const { initial, instanceId, adminCaller } = await setupDecision(
        task,
        onTestFinished,
        {
          proposalTemplate: titleOnly,
        },
      );
      const form = await insertFormSchema({
        processInstanceId: instanceId,
        name: 'Priced form',
        schema: pricedBudget,
      });
      await insertPhaseFormLink({
        instanceId,
        phaseId: 'initial',
        formSchemaId: form.id,
      });

      const result = await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: budgetRules,
      });

      expect(result.data.rules?.voting?.voterBudget).toBe(5000);
    });

    it('refuses a voter budget no priced budget field backs and stores nothing', async ({
      task,
      onTestFinished,
    }) => {
      const { initial, instanceId, adminCaller } = await setupDecision(
        task,
        onTestFinished,
        {
          proposalTemplate: titleOnly,
        },
      );

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: budgetRules,
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

      const stored = (await loadPhaseRows(instanceId)).find(
        ({ id }) => id === initial.id,
      );
      expect(stored?.data.rules).toEqual(initial.data.rules);
    });

    it('saves a budget with the form that prices it in one save', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, initial } = await setupDecision(
        task,
        onTestFinished,
        { proposalTemplate: titleOnly },
      );

      const result = await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          ...budgetRules,
          formSchemas: [{ type: 'proposal', schema: pricedForm }],
        },
      });

      expect(result.data.rules?.voting?.voterBudget).toBe(5000);
    });

    it('refuses a form change that takes away the field a saved budget is priced by', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, initial } = await setupDecision(
        task,
        onTestFinished,
        { proposalTemplate: titleOnly },
      );
      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          ...budgetRules,
          formSchemas: [{ type: 'proposal', schema: pricedForm }],
        },
      });
      const formSchemaId = await loadFormSchemaId(initial.id);

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: {
            formSchemas: [
              {
                type: 'proposal',
                id: formSchemaId,
                schema: { ...titleOnly, required: ['title'] },
              },
            ],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    });

    it("saves a priced budget while another phase's budget is unpriced", async ({
      task,
      onTestFinished,
    }) => {
      const { initial, final, adminCaller } = await setupDecision(
        task,
        onTestFinished,
        {
          proposalTemplate: pricedBudget,
        },
      );
      await db
        .update(processPhases)
        .set({
          data: {
            ...final.data,
            rules: {
              voting: { submit: true, voterBudget: 10, voterCostField: 'cost' },
            },
          },
        })
        .where(eq(processPhases.id, final.id));

      const result = await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: budgetRules,
      });

      expect(result.data.rules?.voting?.voterBudget).toBe(5000);
    });

    it('saves a cost field with no budget, as a knapsack phase with its budget cleared', async ({
      task,
      onTestFinished,
    }) => {
      const { initial, adminCaller } = await setupDecision(
        task,
        onTestFinished,
        {
          proposalTemplate: titleOnly,
        },
      );

      const result = await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          rules: {
            voting: {
              submit: true,
              maxVotesPerMember: 3,
              voterCostField: 'budget',
            },
          },
        },
      });

      expect(result.data.rules?.voting).toEqual({
        submit: true,
        maxVotesPerMember: 3,
        voterCostField: 'budget',
      });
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

  it('edits the dates and text of a phase a published decision has left', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller, rows } = await setupPublishedDecisionAtThirdPhase(
      task,
      onTestFinished,
    );
    const endDate = new Date(Date.now() + 5 * DAY_MS).toISOString();

    await adminCaller.decision.updatePhase({
      phaseId: rows.review.id,
      name: 'Shortlist',
      data: { description: 'Narrow the field', endDate },
    });

    await expectPhase(rows.review, {
      name: 'Shortlist',
      data: { ...rows.review.data, description: 'Narrow the field', endDate },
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

  describe('formSchemas', () => {
    it('creates the form row and links it to the phase when the form has no id', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });

      const [row] = await loadFormRows(instanceId);
      expect(row).toMatchObject({ name: 'Proposal', schema: entrySchema });
      const data = await loadPhaseData(initial.id);
      expect(data).not.toHaveProperty('formSchemaId');
      expect(data).not.toHaveProperty('formSchemas');
      expect(await loadPhaseFormLinks(initial.id)).toEqual([
        { formSchemaId: row?.id, type: ProcessPhaseFormSchemaType.PROPOSAL },
      ]);
    });

    it('gives the client the new row id through getPhaseFormSchemas', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });

      const [row] = await loadFormRows(instanceId);
      expect(
        await adminCaller.decision.getPhaseFormSchemas({
          processInstanceId: instanceId,
          phaseId: 'initial',
          type: 'proposal',
        }),
      ).toEqual({
        formSchemas: [
          {
            id: row?.id,
            name: 'Proposal',
            type: 'proposal',
            schema: entrySchema,
          },
        ],
      });
    });

    it("writes a proposal of the phase under the row and validates its submit against the row's required fields", async ({
      task,
      onTestFinished,
    }) => {
      const { testData, setup, adminCaller, instanceId, initial } =
        await setupDecision(task, onTestFinished);

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });
      const [row] = await loadFormRows(instanceId);
      await adminCaller.decision.updateDecisionInstance({
        instanceId,
        status: ProcessStatus.PUBLISHED,
      });

      const [complete, missingBallotDescription] = await Promise.all([
        testData.createProposal({
          userEmail: setup.userEmail,
          processInstanceId: instanceId,
          proposalData: { title: 'Complete entry' },
        }),
        testData.createProposal({
          userEmail: setup.userEmail,
          processInstanceId: instanceId,
          proposalData: { title: 'Entry without ballot description' },
        }),
      ]);
      expect(complete.formSchemaId).toBe(row?.id);
      expect(missingBallotDescription.formSchemaId).toBe(row?.id);

      await Promise.all([
        seedCollabFragments(complete.id, {
          title: 'Complete entry',
          ballotDescription: 'A short description for the ballot',
        }),
        seedCollabFragments(missingBallotDescription.id, {
          title: 'Entry without ballot description',
        }),
      ]);

      const submitted = await adminCaller.decision.submitProposal({
        proposalId: complete.id,
      });
      expect(submitted.status).toBe(ProposalStatus.SUBMITTED);

      await expect(
        adminCaller.decision.submitProposal({
          proposalId: missingBallotDescription.id,
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    });

    it('changes the row in place when the form has the id of the phase form', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });
      const [created] = await loadFormRows(instanceId);
      if (!created) {
        throw new Error('Expected the phase form row');
      }

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [
            { type: 'proposal', id: created.id, schema: instanceFormSchema },
          ],
        },
      });

      expect(await loadFormRows(instanceId)).toEqual([
        { ...created, schema: instanceFormSchema },
      ]);
      expect(await loadPhaseFormLinks(initial.id)).toEqual([
        { formSchemaId: created.id, type: ProcessPhaseFormSchemaType.PROPOSAL },
      ]);
    });

    it('refuses the id that a leftover pointer of a phase row with no link names', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      const row = await insertFormSchema({
        processInstanceId: instanceId,
        name: 'Pointed form',
        schema: entrySchema,
      });
      await setStalePhaseFormKey({
        instanceId,
        phaseId: 'initial',
        formSchemaId: row.id,
      });

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: {
            formSchemas: [
              { type: 'proposal', id: row.id, schema: instanceFormSchema },
            ],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
      expect(await loadFormRows(instanceId)).toEqual([row]);
    });

    it('creates and links a form with no id when a phase row with no link holds a leftover pointer', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      const row = await insertFormSchema({
        processInstanceId: instanceId,
        name: 'Pointed form',
        schema: entrySchema,
      });
      await setStalePhaseFormKey({
        instanceId,
        phaseId: 'initial',
        formSchemaId: row.id,
      });

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });

      const created = (await loadFormRows(instanceId)).find(
        ({ id }) => id !== row.id,
      );
      expect(await loadPhaseFormLinks(initial.id)).toEqual([
        {
          formSchemaId: created?.id,
          type: ProcessPhaseFormSchemaType.PROPOSAL,
        },
      ]);
    });

    it('stores the trimmed name a create sends', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [
            { type: 'proposal', name: '  Idea form  ', schema: entrySchema },
          ],
        },
      });

      expect(await loadFormRows(instanceId)).toMatchObject([
        { name: 'Idea form' },
      ]);
    });

    it('changes the name when an update sends one and keeps it when an update sends none', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [
            { type: 'proposal', name: 'Idea form', schema: entrySchema },
          ],
        },
      });
      const [created] = await loadFormRows(instanceId);
      if (!created) {
        throw new Error('Expected the phase form row');
      }

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [
            {
              type: 'proposal',
              id: created.id,
              name: 'Application form',
              schema: entrySchema,
            },
          ],
        },
      });
      expect(await loadFormRows(instanceId)).toMatchObject([
        { id: created.id, name: 'Application form' },
      ]);

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [
            { type: 'proposal', id: created.id, schema: instanceFormSchema },
          ],
        },
      });
      expect(await loadFormRows(instanceId)).toMatchObject([
        {
          id: created.id,
          name: 'Application form',
          schema: instanceFormSchema,
        },
      ]);
    });

    it.for([
      { name: '', reason: 'is empty' },
      { name: '   ', reason: 'is only whitespace' },
      { name: 'a'.repeat(257), reason: 'is longer than 256 characters' },
    ])(
      'refuses a form name that $reason',
      async ({ name }, { task, onTestFinished }) => {
        const { adminCaller, instanceId, initial } = await setupDecision(
          task,
          onTestFinished,
        );

        await expect(
          adminCaller.decision.updatePhase({
            phaseId: initial.id,
            data: {
              formSchemas: [{ type: 'proposal', name, schema: entrySchema }],
            },
          }),
        ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(await loadFormRows(instanceId)).toEqual([]);
      },
    );

    it('refuses a form with no id on a decision that is not a draft', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
        { status: ProcessStatus.PUBLISHED },
      );

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
      expect(await loadFormRows(instanceId)).toEqual([]);
      expect(await loadPhaseFormLinks(initial.id)).toEqual([]);
    });

    it('changes the row in place on a decision that is not a draft', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
        { status: ProcessStatus.PUBLISHED },
      );
      const row = await insertFormSchema({
        processInstanceId: instanceId,
        name: 'Proposal',
        schema: entrySchema,
      });
      await setCurrentPhaseFormSchema(instanceId, row.id);

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [
            { type: 'proposal', id: row.id, schema: instanceFormSchema },
          ],
        },
      });

      expect(await loadFormRows(instanceId)).toEqual([
        { ...row, schema: instanceFormSchema },
      ]);
      expect(await loadPhaseFormLinks(initial.id)).toEqual([
        { formSchemaId: row.id, type: ProcessPhaseFormSchemaType.PROPOSAL },
      ]);
    });

    it.for([
      {
        list: 'two forms',
        formSchemas: [
          { type: 'proposal' as const, schema: entrySchema },
          { type: 'proposal' as const, schema: instanceFormSchema },
        ],
      },
      { list: 'an empty list', formSchemas: [] },
    ])('refuses $list', async ({ formSchemas }, { task, onTestFinished }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: { formSchemas },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
      expect(await loadFormRows(instanceId)).toEqual([]);
      expect(await loadPhaseFormLinks(initial.id)).toEqual([]);
    });

    it('refuses a form with no id when the phase already has a form row', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });
      const before = await loadFormRows(instanceId);

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: {
            formSchemas: [{ type: 'proposal', schema: instanceFormSchema }],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
      expect(await loadFormRows(instanceId)).toEqual(before);
    });

    it('refuses the id of the form of another phase', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial, final } = await setupDecision(
        task,
        onTestFinished,
      );
      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });
      await adminCaller.decision.updatePhase({
        phaseId: final.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });
      const finalFormSchemaId = await loadFormSchemaId(final.id);
      const before = await loadFormRows(instanceId);

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: {
            formSchemas: [
              {
                type: 'proposal',
                id: finalFormSchemaId,
                schema: instanceFormSchema,
              },
            ],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
      expect(await loadFormRows(instanceId)).toEqual(before);
    });

    it('refuses the id of a form of another decision', async ({
      task,
      onTestFinished,
    }) => {
      const { testData, adminCaller, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      const other = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const otherRow = await insertFormSchema({
        processInstanceId: other.instance.instance.id,
        name: 'Other form',
        schema: entrySchema,
      });

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: {
            formSchemas: [
              { type: 'proposal', id: otherRow.id, schema: instanceFormSchema },
            ],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
      expect(await loadFormRows(other.instance.instance.id)).toEqual([
        otherRow,
      ]);
      expect(await loadPhaseFormLinks(initial.id)).toEqual([]);
    });

    it('does not change a row of another decision that the phase points at', async ({
      task,
      onTestFinished,
    }) => {
      const { testData, adminCaller, instanceId, initial } =
        await setupDecision(task, onTestFinished);
      const other = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const otherRow = await insertFormSchema({
        processInstanceId: other.instance.instance.id,
        name: 'Other form',
        schema: entrySchema,
      });
      await setCurrentPhaseFormSchema(instanceId, otherRow.id);

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: {
            formSchemas: [
              { type: 'proposal', id: otherRow.id, schema: instanceFormSchema },
            ],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
      expect(await loadFormRows(other.instance.instance.id)).toEqual([
        otherRow,
      ]);
    });

    it('refuses a form that is not a valid JSON Schema', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          data: {
            formSchemas: [
              {
                type: 'proposal',
                schema: {
                  ...entrySchema,
                  properties: {
                    ...entrySchema.properties,
                    ballotDescription: { type: 'string', minLength: -1 },
                  },
                },
              },
            ],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
      expect(await loadFormRows(instanceId)).toEqual([]);
    });

    it.for<{ form: string; schema: FormJsonSchema }>([
      { form: 'has no title field', schema: FORM_WITHOUT_TITLE },
      {
        form: 'does not require its title',
        schema: { ...entrySchema, required: ['ballotDescription'] },
      },
    ])(
      'refuses a form that $form',
      async ({ schema }, { task, onTestFinished }) => {
        const { adminCaller, instanceId, initial } = await setupDecision(
          task,
          onTestFinished,
        );

        await expect(
          adminCaller.decision.updatePhase({
            phaseId: initial.id,
            data: { formSchemas: [{ type: 'proposal', schema }] },
          }),
        ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
        expect(await loadFormRows(instanceId)).toEqual([]);
      },
    );

    it('refuses a caller who is not a decision admin', async ({
      task,
      onTestFinished,
    }) => {
      const { testData, setup, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      const member = await testData.createMemberUser({
        organization: setup.organization,
        instanceProfileIds: [setup.instance.profileId],
      });
      const memberCaller = await createAuthenticatedCaller(member.email);

      await expect(
        memberCaller.decision.updatePhase({
          phaseId: initial.id,
          data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
        }),
      ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
      expect(await loadFormRows(instanceId)).toEqual([]);
    });

    it('leaves the phase name and data unchanged when the form of the same save is invalid', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          name: 'Renamed',
          data: {
            description: 'Changed',
            formSchemas: [{ type: 'proposal', schema: FORM_WITHOUT_TITLE }],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

      expect(await loadFormRows(instanceId)).toEqual([]);
      await expectPhase(initial, { name: initial.name, data: initial.data });
    });

    it('leaves the phase and the form table unchanged when a later check of the same save fails', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      // Settings with no schema fail after the form row is written.
      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          name: 'Renamed',
          data: {
            description: 'Changed',
            settings: { anything: true },
            formSchemas: [{ type: 'proposal', schema: entrySchema }],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

      expect(await loadFormRows(instanceId)).toEqual([]);
      await expectPhase(initial, { name: initial.name, data: initial.data });
    });

    it('leaves the form row and the phase unchanged when a later check of an update fails', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });
      const rowsBefore = await loadFormRows(instanceId);
      const [created] = rowsBefore;
      if (!created) {
        throw new Error('Expected the phase form row');
      }
      const dataBefore = await loadPhaseData(initial.id);

      await expect(
        adminCaller.decision.updatePhase({
          phaseId: initial.id,
          name: 'Renamed',
          data: {
            description: 'Changed',
            settings: { anything: true },
            formSchemas: [
              {
                type: 'proposal',
                id: created.id,
                name: 'Changed form',
                schema: instanceFormSchema,
              },
            ],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

      expect(await loadFormRows(instanceId)).toEqual(rowsBefore);
      expect(await loadPhaseData(initial.id)).toEqual(dataBefore);
      expect(
        (await loadPhaseRows(instanceId)).find(({ id }) => id === initial.id)
          ?.name,
      ).toBe(initial.name);
    });

    it('keeps the form link and stores no pointer when the decision save changes a phase field', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'proposal', schema: entrySchema }] },
      });
      const links = await loadPhaseFormLinks(initial.id);
      const phases = await loadInstancePhases(instanceId);

      await adminCaller.decision.updateDecisionInstance({
        instanceId,
        phases: phases.map((phase) =>
          phase.phaseId === 'initial'
            ? {
                phaseId: phase.phaseId,
                name: phase.name,
                description: 'Changed',
              }
            : { phaseId: phase.phaseId, name: phase.name },
        ),
      });

      const data = await loadPhaseData(initial.id);
      expect(data).toMatchObject({ description: 'Changed' });
      expect(data).not.toHaveProperty('formSchemaId');
      expect(links).toHaveLength(1);
      expect(await loadPhaseFormLinks(initial.id)).toEqual(links);
    });

    it('drops a leftover pointer of a phase row with no link when the decision save changes a phase field', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );
      const row = await insertFormSchema({
        processInstanceId: instanceId,
        name: 'Pointed form',
        schema: entrySchema,
      });
      await setStalePhaseFormKey({
        instanceId,
        phaseId: 'initial',
        formSchemaId: row.id,
      });
      const phases = await loadInstancePhases(instanceId);

      await adminCaller.decision.updateDecisionInstance({
        instanceId,
        phases: phases.map((phase) =>
          phase.phaseId === 'initial'
            ? {
                phaseId: phase.phaseId,
                name: phase.name,
                description: 'Changed',
              }
            : { phaseId: phase.phaseId, name: phase.name },
        ),
      });

      const data = await loadPhaseData(initial.id);
      expect(data).toMatchObject({ description: 'Changed' });
      expect(data).not.toHaveProperty('formSchemaId');
      expect(await loadPhaseFormLinks(initial.id)).toEqual([]);
    });
  });

  describe('rubric form row', () => {
    it('saves a rubric sent as a review form as one form row and one review link only, returns it on the phase, and updates the same row on the next save', async ({
      task,
      onTestFinished,
    }) => {
      const save = (rubric: typeof REVIEW_FORM_SCHEMA) => ({
        formSchemas: [{ type: 'review' as const, schema: rubric }],
      });
      const { adminCaller, instanceId, initial, setup } = await setupDecision(
        task,
        onTestFinished,
      );

      const saved = await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: save(REVIEW_FORM_SCHEMA),
      });
      const [created] = await loadFormRows(instanceId);
      expect(created).toMatchObject({
        name: 'Rubric',
        schema: REVIEW_FORM_SCHEMA,
      });
      expect(await loadPhaseFormLinks(initial.id)).toEqual([
        {
          formSchemaId: created?.id,
          type: ProcessPhaseFormSchemaType.REVIEW,
        },
      ]);
      const storedData = await loadPhaseData(initial.id);
      expect(storedData).not.toHaveProperty('rubricTemplate');
      expect(storedData).not.toHaveProperty('reviewFormSchema');
      expect(saved.data.reviewFormSchema).toEqual(REVIEW_FORM_SCHEMA);
      expect(await loadSlugPhaseRubric(adminCaller, setup)).toEqual(
        REVIEW_FORM_SCHEMA,
      );

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: save(CHANGED_REVIEW_FORM_SCHEMA),
      });
      expect(await loadFormRows(instanceId)).toEqual([
        { ...created, schema: CHANGED_REVIEW_FORM_SCHEMA },
      ]);
      expect(await loadPhaseFormLinks(initial.id)).toEqual([
        {
          formSchemaId: created?.id,
          type: ProcessPhaseFormSchemaType.REVIEW,
        },
      ]);
      expect(await loadPhaseData(initial.id)).not.toHaveProperty(
        'rubricTemplate',
      );
      expect(await loadSlugPhaseRubric(adminCaller, setup)).toEqual(
        CHANGED_REVIEW_FORM_SCHEMA,
      );
    });

    it('reads no rubric that a phase row stores in its data when the phase has no review link', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, setup } = await setupDecision(
        task,
        onTestFinished,
      );
      await setStalePhaseRubric({
        instanceId,
        phaseId: 'initial',
        rubricTemplate: REVIEW_FORM_SCHEMA,
      });

      expect(await loadSlugPhaseRubric(adminCaller, setup)).toBeUndefined();
    });

    it('moves a rubric that a phase row stores in its data to a form row when the rubric is saved', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial, setup } = await setupDecision(
        task,
        onTestFinished,
      );
      await setStalePhaseRubric({
        instanceId,
        phaseId: 'initial',
        rubricTemplate: REVIEW_FORM_SCHEMA,
      });

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [{ type: 'review', schema: CHANGED_REVIEW_FORM_SCHEMA }],
        },
      });

      const [row] = await loadFormRows(instanceId);
      expect(row?.schema).toEqual(CHANGED_REVIEW_FORM_SCHEMA);
      expect(await loadPhaseFormLinks(initial.id)).toEqual([
        { formSchemaId: row?.id, type: ProcessPhaseFormSchemaType.REVIEW },
      ]);
      expect(await loadPhaseData(initial.id)).not.toHaveProperty(
        'rubricTemplate',
      );
      expect(await loadSlugPhaseRubric(adminCaller, setup)).toEqual(
        CHANGED_REVIEW_FORM_SCHEMA,
      );
    });

    it('reads the review link before a rubric that the phase row also stores', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial, setup } = await setupDecision(
        task,
        onTestFinished,
      );
      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'review', schema: REVIEW_FORM_SCHEMA }] },
      });
      await setStalePhaseRubric({
        instanceId,
        phaseId: 'initial',
        rubricTemplate: CHANGED_REVIEW_FORM_SCHEMA,
      });

      expect(await loadSlugPhaseRubric(adminCaller, setup)).toEqual(
        REVIEW_FORM_SCHEMA,
      );
    });

    it('refuses to load the phases of a decision whose phase has two review links', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial, setup } = await setupDecision(
        task,
        onTestFinished,
      );
      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: { formSchemas: [{ type: 'review', schema: REVIEW_FORM_SCHEMA }] },
      });
      const second = await insertFormSchema({
        processInstanceId: instanceId,
        name: 'Second rubric',
        schema: CHANGED_REVIEW_FORM_SCHEMA,
      });
      await db.insert(processPhaseFormSchemas).values({
        processPhaseId: initial.id,
        formSchemaId: second.id,
        type: ProcessPhaseFormSchemaType.REVIEW,
      });

      await expect(
        adminCaller.decision.getDecisionBySlug({ slug: setup.instance.slug }),
      ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
    });

    it('links a proposal form and a rubric to one phase in one save', async ({
      task,
      onTestFinished,
    }) => {
      const { adminCaller, instanceId, initial } = await setupDecision(
        task,
        onTestFinished,
      );

      await adminCaller.decision.updatePhase({
        phaseId: initial.id,
        data: {
          formSchemas: [
            { type: 'proposal', schema: entrySchema },
            { type: 'review', name: 'Scoring', schema: REVIEW_FORM_SCHEMA },
          ],
        },
      });

      const rows = await loadFormRows(instanceId);
      const proposalRow = rows.find(({ name }) => name === 'Proposal');
      const rubricRow = rows.find(({ name }) => name === 'Scoring');
      expect(rows).toHaveLength(2);
      expect(rubricRow?.schema).toEqual(REVIEW_FORM_SCHEMA);
      const links = await loadPhaseFormLinks(initial.id);
      expect(links).toHaveLength(2);
      expect(links).toEqual(
        expect.arrayContaining([
          {
            formSchemaId: proposalRow?.id,
            type: ProcessPhaseFormSchemaType.PROPOSAL,
          },
          {
            formSchemaId: rubricRow?.id,
            type: ProcessPhaseFormSchemaType.REVIEW,
          },
        ]),
      );
    });

    it.for([
      {
        conflict: 'two review forms',
        data: {
          formSchemas: [
            { type: 'review' as const, schema: REVIEW_FORM_SCHEMA },
            { type: 'review' as const, schema: CHANGED_REVIEW_FORM_SCHEMA },
          ],
        },
      },
      {
        conflict: 'a review form with the id of a form of another phase',
        data: {
          formSchemas: [
            {
              type: 'review' as const,
              id: randomUUID(),
              schema: REVIEW_FORM_SCHEMA,
            },
          ],
        },
      },
    ])(
      'refuses $conflict and writes nothing',
      async ({ data }, { task, onTestFinished }) => {
        const { adminCaller, instanceId, initial } = await setupDecision(
          task,
          onTestFinished,
        );

        await expect(
          adminCaller.decision.updatePhase({ phaseId: initial.id, data }),
        ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
        expect(await loadFormRows(instanceId)).toEqual([]);
        expect(await loadPhaseFormLinks(initial.id)).toEqual([]);
        expect(await loadPhaseData(initial.id)).not.toHaveProperty(
          'rubricTemplate',
        );
      },
    );

    it('rejects a review form from a member without decisions ADMIN and writes nothing', async ({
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
          data: {
            formSchemas: [{ type: 'review', schema: REVIEW_FORM_SCHEMA }],
          },
        }),
      ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
      expect(await loadPhaseFormLinks(phase.id)).toEqual([]);
      await expectPhase(phase, UNCHANGED);
    });
  });
});

const UNCHANGED = { name: PHASE_NAME, data: {} };

const DAY_0 = '2026-11-30T00:00:00.000Z';
const DAY_1 = '2026-12-01T00:00:00.000Z';
const DAY_2 = '2026-12-02T00:00:00.000Z';
const ENDS_BEFORE_START = {
  cause: {
    name: 'ValidationError',
    message: expect.stringContaining('cannot end before it starts'),
  },
};

const BUDGET_SCHEMA = {
  type: 'object' as const,
  properties: { budget: { type: 'number' as const, minimum: 0 } },
};

const PROPOSAL_TEMPLATE = {
  type: 'object' as const,
  properties: { budget: { type: 'number' as const, minimum: 0 } },
};

const categoryForm = (...labels: string[]): FormJsonSchema => ({
  ...entrySchema,
  properties: {
    ...entrySchema.properties,
    category: buildCategorySchema(labels),
  },
});

// Terms are global, so each test cleans up the ones its unique label created.
// The shared taxonomy comes first: concurrent saves would each try to create it.
const createCategoryLabel = async (
  onTestFinished: (fn: () => void | Promise<void>) => void,
) => {
  await seedProposalTaxonomy([], onTestFinished);
  const label = `Parks ${randomUUID()}`;
  onTestFinished(async () => {
    await db.delete(taxonomyTerms).where(ilike(taxonomyTerms.label, label));
  });
  return label;
};

// Any casing counts, so a duplicate under another slug would show up too.
const countTerms = async (label: string) =>
  (
    await db
      .select()
      .from(taxonomyTerms)
      .where(ilike(taxonomyTerms.label, label))
  ).length;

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

const FORM_WITHOUT_TITLE: FormJsonSchema = {
  type: 'object',
  required: ['ballotDescription'],
  'x-field-order': ['ballotDescription'],
  properties: {
    ballotDescription: { type: 'string', 'x-format': 'long-text' },
  },
};

async function setupDecision(
  task: { id: string },
  onTestFinished: (fn: () => void | Promise<void>) => void,
  {
    status,
    proposalTemplate = instanceFormSchema,
  }: { status?: ProcessStatus; proposalTemplate?: FormJsonSchema } = {},
) {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    proposalTemplate,
    status,
  });
  const instanceId = setup.instance.instance.id;
  const adminCaller = await createAuthenticatedCaller(setup.userEmail);
  const [initial, final] = await loadPhaseRows(instanceId);
  if (!initial || !final) {
    throw new Error('Expected the template phase rows');
  }

  return { testData, setup, adminCaller, instanceId, initial, final };
}

const loadSlugPhaseRubric = async (
  caller: Awaited<ReturnType<typeof createAuthenticatedCaller>>,
  setup: { instance: { slug: string } },
) => {
  const decision = await caller.decision.getDecisionBySlug({
    slug: setup.instance.slug,
  });
  return decision.processInstance.instanceData.phases?.find(
    ({ phaseId }) => phaseId === 'initial',
  )?.reviewFormSchema;
};

const loadFormRows = (processInstanceId: string) =>
  db.query.formSchemas.findMany({ where: { processInstanceId } });

const loadPhaseData = async (phaseId: string) =>
  (
    await db.query.processPhases.findFirst({
      where: { id: phaseId },
      columns: { data: true },
    })
  )?.data;

const loadFormSchemaId = async (phaseId: string) => {
  const [link] = await loadPhaseFormLinks(phaseId);
  if (!link) {
    throw new Error(`Phase ${phaseId} has no form row`);
  }
  return link.formSchemaId;
};
