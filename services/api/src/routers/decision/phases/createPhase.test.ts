import {
  Channels,
  STARTED_PHASES_LOCKED,
  createDefaultProposalForm,
} from '@op/common';
import {
  TestDecisionsDataManager,
  loadStoredPhaseFormKeys,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  EntityType,
  ProcessPhaseFormSchemaType,
  ProcessStatus,
  processInstances,
  processPhases,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  entrySchema,
  insertFormSchema,
  instanceFormSchema,
  loadPhaseFormLinks,
  setCurrentBlobPhaseFormSchema,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  createUnauthenticatedCaller,
  expectNoProfileNamed,
  listPhaseIds,
  loadBlobPhases,
  loadInstanceData,
  loadInstancePhases,
  loadPhaseRows,
  loadTransitionLinks,
  setupDraftDecisionWithPastPhases,
  setupPublishedDateDecision,
  setupPublishedDecisionAtThirdPhase,
} from '../../../test/helpers/phaseTestUtils';
import {
  createAuthenticatedCaller,
  createChannelRecordingCaller,
} from '../../../test/supabase-utils';

type OnTestFinished = (fn: () => void | Promise<void>) => void;
type Caller = Awaited<ReturnType<typeof createAuthenticatedCaller>>;

describe.concurrent('createPhase', () => {
  it('broadcasts on the decision instance channel', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, setup, instanceId } = await setupDecision(
      task,
      onTestFinished,
    );
    const { caller, mutationChannels } = await createChannelRecordingCaller(
      setup.userEmail,
    );

    const result = await caller.decision.createPhase({
      instanceId,
      name: 'Submissions',
      sortOrder: 0,
    });
    testData.trackProfileForCleanup(result.profileId);

    expect(mutationChannels).toEqual([Channels.decisionInstance(instanceId)]);
  });

  it('broadcasts nothing when the create is refused', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, setup, instanceId } = await setupDecision(
      task,
      onTestFinished,
    );
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const { caller, mutationChannels } = await createChannelRecordingCaller(
      member.email,
    );

    await expect(
      caller.decision.createPhase({
        instanceId,
        name: 'Submissions',
        sortOrder: 0,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    expect(mutationChannels).toEqual([]);
  });

  it('creates a phase and its profile as a decision admin', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );
    const blobPhases = await loadBlobPhases(instanceId);

    const result = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Submissions',
      sortOrder: 0,
      data: { description: 'Pitch an idea' },
    });
    testData.trackProfileForCleanup(result.profileId);

    expect(result).toMatchObject({
      processInstanceId: instanceId,
      sortOrder: 0,
      name: 'Submissions',
    });

    const [phase, profile] = await Promise.all([
      db.query.processPhases.findFirst({ where: { id: result.id } }),
      db.query.profiles.findFirst({ where: { id: result.profileId } }),
    ]);
    expect(phase?.data).toEqual({ description: 'Pitch an idea' });
    expect(profile?.type).toBe(EntityType.PHASE);
    expect(profile?.slug).toBe(result.slug);
    expect(await loadBlobPhases(instanceId)).toEqual(blobPhases);
  });

  it('lets a second user granted decisions ADMIN create a phase', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, setup, instanceId } = await setupDecision(
      task,
      onTestFinished,
    );

    const admin = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    await testData.grantProfileAccess(
      setup.instance.profileId,
      admin.authUserId,
      admin.email,
      true,
    );
    const caller = await createAuthenticatedCaller(admin.email);

    const result = await caller.decision.createPhase({
      instanceId,
      name: 'Submissions',
      sortOrder: 0,
    });
    testData.trackProfileForCleanup(result.profileId);

    expect(result.processInstanceId).toBe(instanceId);
  });

  it('rejects a member without decisions ADMIN', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, setup, instanceId } = await setupDecision(
      task,
      onTestFinished,
    );

    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });

    await expectRejectedAndNothingWritten(
      await createAuthenticatedCaller(member.email),
      instanceId,
    );
  });

  it('rejects a member without decisions ADMIN before checking their schema', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, setup, instanceId } = await setupDecision(
      task,
      onTestFinished,
    );

    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const caller = await createAuthenticatedCaller(member.email);

    await expect(
      caller.decision.createPhase({
        instanceId,
        name: 'Voting',
        sortOrder: 0,
        data: { settingsSchema: { type: 'string', minLength: -1 } },
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('rejects an org admin without a decision grant', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, setup, instanceId } = await setupDecision(
      task,
      onTestFinished,
    );

    const orgAdmin = await testData.createMemberUser({
      organization: setup.organization,
      orgRoleId: ROLES.ADMIN.id,
    });

    await expectRejectedAndNothingWritten(
      await createAuthenticatedCaller(orgAdmin.email),
      instanceId,
    );
  });

  it('rejects the admin of a different decision', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId } = await setupDecision(task, onTestFinished);
    const other = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    await expectRejectedAndNothingWritten(
      await createAuthenticatedCaller(other.userEmail),
      instanceId,
    );
  });

  it('rejects a user with no access to the decision', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId } = await setupDecision(task, onTestFinished);
    const outsider = await testData.createDecisionSetup({
      instanceCount: 0,
      grantAccess: false,
    });

    await expectRejectedAndNothingWritten(
      await createAuthenticatedCaller(outsider.userEmail),
      instanceId,
    );
  });

  it('returns not found for an unknown instance', async ({
    task,
    onTestFinished,
  }) => {
    const { adminCaller } = await setupDecision(task, onTestFinished);

    await expect(
      adminCaller.decision.createPhase({
        instanceId: randomUUID(),
        name: 'Submissions',
        sortOrder: 0,
      }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
  });

  it('rejects a sortOrder that does not fit the column', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );

    await expect(
      adminCaller.decision.createPhase({
        instanceId,
        name: 'Submissions',
        sortOrder: 2 ** 31,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('rejects an empty name and an invalid startDate', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );

    await expect(
      adminCaller.decision.createPhase({
        instanceId,
        name: '  ',
        sortOrder: 0,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await expect(
      adminCaller.decision.createPhase({
        instanceId,
        name: 'Submissions',
        sortOrder: 0,
        data: { startDate: 'tomorrow' },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('accepts a null headline and stores no headline', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );

    const phase = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Submissions',
      sortOrder: 0,
      data: {
        description: 'Pitch an idea',
        headline: null,
      },
    });

    const stored = await db.query.processPhases.findFirst({
      where: { id: phase.id },
      columns: { data: true },
    });
    expect(stored?.data).toEqual({ description: 'Pitch an idea' });
  });

  it('drops a sent proposal form instead of storing it on the phase', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );

    // In a variable: the input type no longer has this key.
    const data = {
      description: 'Pitch an idea',
      proposalTemplate: {
        type: 'object',
        properties: { title: { type: 'string' } },
        required: ['title'],
      },
    };
    const result = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Submissions',
      sortOrder: 0,
      data,
    });
    testData.trackProfileForCleanup(result.profileId);

    const phase = await db.query.processPhases.findFirst({
      where: { id: result.id },
      columns: { data: true },
    });
    expect(phase?.data).toEqual({ description: 'Pitch an idea' });
  });

  it('refuses a phase that ends before it starts, names it and creates nothing', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );

    const before = await listPhaseIds(instanceId);

    const name = `Backwards ${randomUUID()}`;
    await expect(
      adminCaller.decision.createPhase({
        instanceId,
        name,
        sortOrder: 0,
        data: {
          startDate: '2026-12-02T00:00:00.000Z',
          endDate: '2026-12-01T00:00:00.000Z',
        },
      }),
    ).rejects.toMatchObject({
      cause: {
        name: 'ValidationError',
        message: expect.stringContaining(name),
      },
    });

    expect(await listPhaseIds(instanceId)).toEqual(before);
    await expectNoProfileNamed(name);
  });

  it('accepts a phase that starts and ends on the same day', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );

    const sameDay = {
      startDate: '2026-12-01T00:00:00.000Z',
      endDate: '2026-12-01T00:00:00.000Z',
    };
    const result = await adminCaller.decision.createPhase({
      instanceId,
      name: 'One-day vote',
      sortOrder: 0,
      data: sameDay,
    });
    testData.trackProfileForCleanup(result.profileId);

    const phase = await db.query.processPhases.findFirst({
      where: { id: result.id },
      columns: { data: true },
    });
    expect(phase?.data).toEqual(sameDay);
  });

  it('accepts a settings schema, settings and a pipeline from the client', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );

    const data = {
      settingsSchema: {
        type: 'object' as const,
        properties: { budget: { type: 'number' as const, minimum: 0 } },
      },
      settings: { budget: 50000 },
      selectionPipeline: {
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
      },
    };
    const result = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Voting',
      sortOrder: 0,
      data,
    });
    testData.trackProfileForCleanup(result.profileId);

    const phase = await db.query.processPhases.findFirst({
      where: { id: result.id },
    });
    expect(phase?.data).toEqual(data);
  });

  it('rejects settings without a schema and a pipeline block no executor handles', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );

    await expect(
      adminCaller.decision.createPhase({
        instanceId,
        name: 'Voting',
        sortOrder: 0,
        data: { settings: { budget: 50000 } },
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    await expect(
      adminCaller.decision.createPhase({
        instanceId,
        name: 'Voting',
        sortOrder: 0,
        data: {
          selectionPipeline: {
            version: '1.0.0',
            // @ts-expect-error not a block type
            blocks: [{ id: 'top', type: 'limt', count: 3 }],
          },
        },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('gives a decision with no rows a row per blob phase before adding the phase', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );
    await testData.removePhaseRows(instanceId);
    const blobPhases = await loadBlobPhases(instanceId);

    const added = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Added',
      sortOrder: 2,
    });
    testData.trackProfileForCleanup(added.profileId);

    const phases = await loadInstancePhases(instanceId);
    expect(phases.map(({ phaseId }) => phaseId)).toEqual([
      'initial',
      'final',
      added.slug,
    ]);
    expect(await loadBlobPhases(instanceId)).toEqual(blobPhases);
  });

  describe('form row', () => {
    it("gives a phase that collects proposals a row holding the decision's template, not a sent one", async ({
      task,
      onTestFinished,
    }) => {
      const { testData, instanceId, adminCaller } = await setupDecision(
        task,
        onTestFinished,
      );
      const { instanceData } = await loadInstanceData(instanceId);
      await db
        .update(processInstances)
        .set({
          instanceData: {
            ...instanceData,
            proposalTemplate: instanceFormSchema,
          },
        })
        .where(eq(processInstances.id, instanceId));

      // In a variable: the input type no longer has this key.
      const data = {
        rules: { proposals: { submit: true } },
        proposalTemplate: entrySchema,
      };
      const added = await adminCaller.decision.createPhase({
        instanceId,
        name: 'Submissions',
        sortOrder: 2,
        data,
      });
      testData.trackProfileForCleanup(added.profileId);

      const [row] = await loadFormRows(instanceId);
      expect(row).toMatchObject({
        name: 'Proposal',
        schema: instanceFormSchema,
      });
      expect(await loadPhaseData(added.id)).not.toHaveProperty('formSchemaId');
      expect(await loadPhaseFormLinks(added.id)).toEqual([
        { formSchemaId: row?.id, type: ProcessPhaseFormSchemaType.PROPOSAL },
      ]);
    });

    it('gives a phase with no template to copy the default form, its title named as sent', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({ instanceCount: 0 });
      const caller = await createAuthenticatedCaller(setup.userEmail);
      const created = await caller.decision.createInstance({
        name: `Blank ${task.id}`,
        type: 'other',
        phases: [],
      });
      testData.trackProfileForCleanup(created.id);
      const instanceId = created.processInstance.id;

      const added = await caller.decision.createPhase({
        instanceId,
        name: 'Submissions',
        sortOrder: 0,
        data: { rules: { proposals: { submit: true } } },
        proposalTitleLabel: 'Magaca soo gudbinta',
      });
      testData.trackProfileForCleanup(added.profileId);

      const [row] = await loadFormRows(instanceId);
      expect(row?.schema).toEqual(
        createDefaultProposalForm('Magaca soo gudbinta'),
      );
    });

    it("gives a develop phase with no template a row holding the decision's template", async ({
      task,
      onTestFinished,
    }) => {
      const { testData, instanceId, adminCaller } = await setupDecision(
        task,
        onTestFinished,
      );
      const { instanceData } = await loadInstanceData(instanceId);
      await db
        .update(processInstances)
        .set({
          instanceData: {
            ...instanceData,
            proposalTemplate: instanceFormSchema,
          },
        })
        .where(eq(processInstances.id, instanceId));

      const added = await adminCaller.decision.createPhase({
        instanceId,
        name: 'Develop',
        sortOrder: 2,
        data: { rules: { proposals: { develop: true } } },
      });
      testData.trackProfileForCleanup(added.profileId);

      const [row] = await loadFormRows(instanceId);
      expect(row?.schema).toEqual(instanceFormSchema);
      expect(await loadPhaseFormLinks(added.id)).toEqual([
        { formSchemaId: row?.id, type: ProcessPhaseFormSchemaType.PROPOSAL },
      ]);
    });

    it('drops a sent rubric: the phase gets no rubric row, no review link and no rubric in its data', async ({
      task,
      onTestFinished,
    }) => {
      const { testData, instanceId, adminCaller } = await setupDecision(
        task,
        onTestFinished,
      );

      // In a variable: the input type no longer has this key.
      const data = {
        rules: { proposals: { submit: true } },
        rubricTemplate: REVIEW_FORM_SCHEMA,
      };
      const added = await adminCaller.decision.createPhase({
        instanceId,
        name: 'Submissions',
        sortOrder: 2,
        data,
      });
      testData.trackProfileForCleanup(added.profileId);

      const [proposalRow, ...otherRows] = await loadFormRows(instanceId);
      expect(proposalRow?.name).toBe('Proposal');
      expect(otherRows).toEqual([]);
      expect(await loadPhaseFormLinks(added.id)).toEqual([
        {
          formSchemaId: proposalRow?.id,
          type: ProcessPhaseFormSchemaType.PROPOSAL,
        },
      ]);
      expect(await loadPhaseData(added.id)).not.toHaveProperty(
        'rubricTemplate',
      );
    });

    it('gives a phase that collects no proposals no row', async ({
      task,
      onTestFinished,
    }) => {
      const { testData, instanceId, adminCaller } = await setupDecision(
        task,
        onTestFinished,
      );

      const added = await adminCaller.decision.createPhase({
        instanceId,
        name: 'Vote',
        sortOrder: 2,
        data: { rules: { voting: { submit: true } } },
      });
      testData.trackProfileForCleanup(added.profileId);

      expect(await loadFormRows(instanceId)).toEqual([]);
      expect(await loadPhaseData(added.id)).not.toHaveProperty('formSchemaId');
      expect(await loadPhaseFormLinks(added.id)).toEqual([]);
    });

    it('gives a phase added to a launched decision a row', async ({
      task,
      onTestFinished,
    }) => {
      const { testData, instanceId, adminCaller } = await setupDecision(
        task,
        onTestFinished,
      );
      await adminCaller.decision.updateDecisionInstance({
        instanceId,
        status: ProcessStatus.PUBLISHED,
      });

      const added = await adminCaller.decision.createPhase({
        instanceId,
        name: 'Late submissions',
        sortOrder: 2,
        data: { rules: { proposals: { submit: true } } },
      });
      testData.trackProfileForCleanup(added.profileId);

      const [row] = await loadFormRows(instanceId);
      expect(await loadPhaseFormLinks(added.id)).toEqual([
        { formSchemaId: row?.id, type: ProcessPhaseFormSchemaType.PROPOSAL },
      ]);
    });

    it('converts blob phases without rows and gives only the added phase one', async ({
      task,
      onTestFinished,
    }) => {
      const { testData, instanceId, adminCaller } = await setupDecision(
        task,
        onTestFinished,
      );
      await testData.removePhaseRows(instanceId);

      const added = await adminCaller.decision.createPhase({
        instanceId,
        name: 'Added',
        sortOrder: 2,
        data: { rules: { proposals: { submit: true } } },
      });
      testData.trackProfileForCleanup(added.profileId);

      const [row, ...others] = await loadFormRows(instanceId);
      expect(others).toEqual([]);
      const rows = await loadPhaseRows(instanceId);
      expect(
        rows.map(({ id, formSchemas }) => [
          id === added.id,
          formSchemas[0]?.id,
        ]),
      ).toEqual([
        [false, undefined],
        [false, undefined],
        [true, row?.id],
      ]);
    });

    it('links the form a blob phase points at when it converts the blob phases, and stores no pointer', async ({
      task,
      onTestFinished,
    }) => {
      const { testData, instanceId, adminCaller } = await setupDecision(
        task,
        onTestFinished,
      );
      const form = await insertFormSchema({
        processInstanceId: instanceId,
        name: 'Blob form',
        schema: entrySchema,
      });
      await testData.removePhaseRows(instanceId);
      await setCurrentBlobPhaseFormSchema(instanceId, form.id);

      const added = await adminCaller.decision.createPhase({
        instanceId,
        name: 'Vote',
        sortOrder: 2,
        data: { rules: { voting: { submit: true } } },
      });
      testData.trackProfileForCleanup(added.profileId);

      const rows = await loadPhaseRows(instanceId);
      expect(
        await Promise.all(rows.map(({ id }) => loadPhaseFormLinks(id))),
      ).toEqual(
        rows.map((_, index) =>
          index === 0
            ? [
                {
                  formSchemaId: form.id,
                  type: ProcessPhaseFormSchemaType.PROPOSAL,
                },
              ]
            : [],
        ),
      );
      await expect(loadStoredPhaseFormKeys(instanceId)).resolves.toEqual(
        rows.map(() => null),
      );
    });
  });

  it('refuses a phase after a date-advanced phase with no end date and writes nothing', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );
    await db
      .update(processInstances)
      .set({ status: ProcessStatus.PUBLISHED })
      .where(eq(processInstances.id, instanceId));
    const [stored] = (await loadPhaseRows(instanceId)).slice(-1);
    if (!stored) {
      throw new Error('The last phase row was not found');
    }
    const { endDate: _endDate, ...data } = stored.data;
    await db
      .update(processPhases)
      .set({ data: { ...data, rules: { advancement: { method: 'date' } } } })
      .where(eq(processPhases.id, stored.id));

    const before = await listPhaseIds(instanceId);
    expect(before.length).toBeGreaterThan(0);

    const name = `After Date ${randomUUID()}`;
    await expect(
      adminCaller.decision.createPhase({
        instanceId,
        name,
        sortOrder: before.length,
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

    expect(await listPhaseIds(instanceId)).toEqual(before);
    await expectNoProfileNamed(name);
  });

  it('places a phase added at a taken sortOrder before the phase already there', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, adminCaller } = await setupDecision(
      task,
      onTestFinished,
    );
    const existing = await loadPhaseRows(instanceId);
    expect(existing.length).toBeGreaterThan(1);

    const added = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Added',
      sortOrder: 0,
    });
    testData.trackProfileForCleanup(added.profileId);

    expect(added.sortOrder).toBe(0);
    expect(
      (await loadPhaseRows(instanceId)).map(({ id, sortOrder }) => ({
        id,
        sortOrder,
      })),
    ).toEqual(
      [added, ...existing].map(({ id }, sortOrder) => ({ id, sortOrder })),
    );
  });

  it('links a transition to a phase added to a published date decision', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, adminCaller, initial, final, endDate } =
      await setupPublishedDateDecision(task, onTestFinished);

    const added = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Added',
      sortOrder: 1,
    });
    testData.trackProfileForCleanup(added.profileId);

    expect(await loadPhaseRows(instanceId)).toMatchObject([
      { id: initial.id },
      { id: added.id },
      { id: final.id },
    ]);
    expect(await loadTransitionLinks(instanceId)).toEqual([
      {
        fromStateId: 'initial',
        toStateId: added.slug,
        fromPhaseId: initial.id,
        toPhaseId: added.id,
        scheduledDate: endDate,
      },
    ]);
  });

  it('refuses a phase inserted before the current one and keeps the phases and transitions', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows } =
      await setupPublishedDecisionAtThirdPhase(task, onTestFinished);
    const rowsBefore = await loadPhaseRows(instanceId);
    const linksBefore = await loadTransitionLinks(instanceId);

    await expect(
      adminCaller.decision.createPhase({
        instanceId,
        name: 'Added',
        sortOrder: rows.voting.sortOrder,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'ValidationError', message: STARTED_PHASES_LOCKED },
    });

    expect(await loadPhaseRows(instanceId)).toEqual(rowsBefore);
    expect(await loadTransitionLinks(instanceId)).toEqual(linksBefore);
  });

  it('adds a phase after the current one of a published decision', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, instanceId, adminCaller, rows } =
      await setupPublishedDecisionAtThirdPhase(task, onTestFinished);

    const added = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Added',
      sortOrder: rows.results.sortOrder,
    });
    testData.trackProfileForCleanup(added.profileId);

    expect(await loadPhaseRows(instanceId)).toMatchObject([
      { id: rows.submission.id },
      { id: rows.review.id },
      { id: rows.voting.id },
      { id: added.id },
      { id: rows.results.id },
    ]);
  });

  it('adds a phase before the current one while the decision is a draft', async ({
    task,
    onTestFinished,
  }) => {
    const { instanceId, adminCaller, rows, testData } =
      await setupDraftDecisionWithPastPhases(task, onTestFinished);

    const added = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Added',
      sortOrder: rows.review.sortOrder,
    });
    testData.trackProfileForCleanup(added.profileId);

    expect((await loadPhaseRows(instanceId)).map(({ id }) => id)).toEqual([
      rows.submission.id,
      added.id,
      rows.review.id,
      rows.voting.id,
      rows.results.id,
    ]);
  });

  it('requires authentication', async () => {
    const caller = await createUnauthenticatedCaller();

    await expect(
      caller.decision.createPhase({
        instanceId: randomUUID(),
        name: 'Submissions',
        sortOrder: 0,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'AccessTierError', callerTier: 'none' },
    });
  });
});

const setupDecision = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });

  return {
    testData,
    setup,
    instanceId: setup.instance.instance.id,
    adminCaller: await createAuthenticatedCaller(setup.userEmail),
  };
};

const expectRejectedAndNothingWritten = async (
  caller: Caller,
  instanceId: string,
) => {
  const name = `Forbidden ${randomUUID()}`;

  await expect(
    caller.decision.createPhase({
      instanceId,
      name,
      sortOrder: 0,
    }),
  ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

  await expectNoProfileNamed(name);
};

const REVIEW_FORM_SCHEMA = {
  type: 'object' as const,
  properties: {
    score: { type: 'integer' as const, minimum: 1, maximum: 5 },
  },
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
