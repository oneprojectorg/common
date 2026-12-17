import { categoryTermUri } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq, inArray } from '@op/db/client';
import {
  organizationUsers,
  processInstances,
  taxonomies,
  taxonomyTerms,
} from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  insertFormSchema,
  insertPhaseFormLink,
  setStalePhaseFormKey,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import { createWizardDraft } from '../../../test/helpers/wizardDraftTestUtils';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

/**
 * Creates a "proposal" taxonomy with the given terms for testing.
 * Returns cleanup function and the created term records.
 */
async function seedProposalTaxonomy(
  termLabels: string[],
  onTestFinished: (fn: () => void | Promise<void>) => void,
) {
  const taxonomyId = randomUUID();

  // Use onConflictDoNothing since the "proposal" taxonomy may already exist
  // from a concurrent test. If it already exists, look up the existing one.
  const [inserted] = await db
    .insert(taxonomies)
    .values({ id: taxonomyId, name: 'proposal' })
    .onConflictDoNothing({ target: taxonomies.name })
    .returning({ id: taxonomies.id });

  let resolvedTaxonomyId: string;

  if (inserted) {
    resolvedTaxonomyId = inserted.id;
  } else {
    // Another test created it — look up the existing one
    const [existing] = await db
      .select({ id: taxonomies.id })
      .from(taxonomies)
      .where(eq(taxonomies.name, 'proposal'));
    if (!existing) {
      throw new Error('proposal taxonomy not found after conflict');
    }
    resolvedTaxonomyId = existing.id;
  }

  const termRecords = termLabels.map((label) => ({
    id: randomUUID(),
    taxonomyId: resolvedTaxonomyId,
    // Mirror production term creation (ensureProposalTaxonomyTerms) — the same
    // slug helper getProcessCategories looks terms up by.
    termUri: categoryTermUri(label),
    label,
  }));

  if (termRecords.length > 0) {
    await db.insert(taxonomyTerms).values(termRecords);
  }

  onTestFinished(async () => {
    if (termRecords.length > 0) {
      await db.delete(taxonomyTerms).where(
        inArray(
          taxonomyTerms.id,
          termRecords.map((t) => t.id),
        ),
      );
    }
  });

  return { taxonomyId: resolvedTaxonomyId, termRecords };
}

/**
 * Injects config.categories into an existing process instance's instanceData.
 */
async function injectInstanceCategories(
  instanceId: string,
  categories: Array<{ id: string; label: string; description: string }>,
) {
  const [instance] = await db
    .select({ instanceData: processInstances.instanceData })
    .from(processInstances)
    .where(eq(processInstances.id, instanceId));

  if (!instance) {
    throw new Error(`Instance ${instanceId} not found`);
  }

  const instanceData = instance.instanceData as Record<string, unknown>;
  await db
    .update(processInstances)
    .set({
      instanceData: {
        ...instanceData,
        config: {
          ...((instanceData.config as Record<string, unknown>) ?? {}),
          categories,
        },
      },
    })
    .where(eq(processInstances.id, instanceId));
}

function firstPhaseId(instanceData: { phases?: { phaseId: string }[] }) {
  const phaseId = instanceData.phases?.[0]?.phaseId;
  if (!phaseId) {
    throw new Error('Test instance has no phases');
  }
  return phaseId;
}

function phaseIds(instanceData: { phases?: { phaseId: string }[] }) {
  const ids = (instanceData.phases ?? []).map(({ phaseId }) => phaseId);
  if (ids.length < 2) {
    throw new Error('Test instance has fewer than two phases');
  }
  return ids;
}

function singleCategoryForm(labels: string[]) {
  return {
    type: 'object',
    properties: {
      category: {
        type: ['string', 'null'],
        'x-format': 'dropdown',
        oneOf: [
          ...labels.map((label) => ({ const: label, title: label })),
          { const: null, title: '' },
        ],
      },
    },
  };
}

function multipleCategoryForm(labels: string[]) {
  return {
    type: 'object',
    properties: {
      category: {
        type: 'array',
        'x-format': 'dropdown',
        items: {
          type: 'string',
          oneOf: labels.map((label) => ({ const: label, title: label })),
        },
      },
    },
  };
}

async function createDecisionWithTwoProposalForms({
  testData,
  termLabel,
  onTestFinished,
}: {
  testData: TestDecisionsDataManager;
  termLabel: string;
  onTestFinished: (fn: () => void | Promise<void>) => void;
}) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const instanceId = setup.instance.instance.id;
  await seedProposalTaxonomy([termLabel], onTestFinished);
  const phaseId = firstPhaseId(setup.instance.instance.instanceData);
  const [first, second] = await Promise.all(
    ['First form', 'Second form'].map((name) =>
      testData.createFormSchema({
        processInstanceId: instanceId,
        name,
        schema: singleCategoryForm([termLabel]),
      }),
    ),
  );
  if (!first || !second) {
    throw new Error('Expected two form rows');
  }
  await testData.setPhaseFormSchemaId({
    instanceId,
    phaseId,
    formSchemaId: first.id,
  });
  await insertPhaseFormLink({ instanceId, phaseId, formSchemaId: second.id });
  return { setup, instanceId };
}

describe.concurrent('getCategories permissions', () => {
  it('should allow access for a user with profile-level permissions', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getCategories({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toEqual([]);
  });

  it('should allow access for a member with profile-level permissions', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const memberUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const memberCaller = await createAuthenticatedCaller(memberUser.email);

    const result = await memberCaller.decision.getCategories({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toEqual([]);
  });

  it('should allow access via org-level fallback when user lacks profile access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
    });

    const instance = setup.instance;

    // The admin user has org-level access (created the org) but no profile-level
    // access on the instance (grantAccess: false). The org fallback should allow access.
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getCategories({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toEqual([]);
  });

  it('should deny access for a user with no profile or org access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a member user with no instance profile access
    const outsiderUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [],
    });

    // Remove the user from the organization so they have no org-level fallback
    await db
      .delete(organizationUsers)
      .where(eq(organizationUsers.authUserId, outsiderUser.authUserId));

    const unauthorizedCaller = await createAuthenticatedCaller(
      outsiderUser.email,
    );

    await expect(
      unauthorizedCaller.decision.getCategories({
        processInstanceId: instance.instance.id,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('should allow access via org member role fallback when user has no profile access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a member with org access but no instance profile access
    const memberUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [],
    });

    const memberCaller = await createAuthenticatedCaller(memberUser.email);

    // Member role at org level has decisions READ permission,
    // so this should succeed via org fallback
    const result = await memberCaller.decision.getCategories({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toEqual([]);
  });
});

describe.concurrent('getCategories category matching', () => {
  it('should return matched categories when config.categories and taxonomy terms exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Use unique labels per test to avoid (taxonomyId, termUri) unique constraint
    // collisions when tests run concurrently against the shared "proposal" taxonomy
    const { termRecords } = await seedProposalTaxonomy(
      ['Renewable Energy', 'Food Security'],
      onTestFinished,
    );

    await injectInstanceCategories(instance.instance.id, [
      {
        id: 'cat-1',
        label: 'Renewable Energy',
        description: 'Renewable energy proposals',
      },
      {
        id: 'cat-2',
        label: 'Food Security',
        description: 'Food security proposals',
      },
    ]);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getCategories({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toHaveLength(2);
    expect(result.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: termRecords[0]!.id,
          name: 'Renewable Energy',
          termUri: 'renewable-energy',
        }),
        expect.objectContaining({
          id: termRecords[1]!.id,
          name: 'Food Security',
          termUri: 'food-security',
        }),
      ]),
    );
  });

  it('should only return categories that match taxonomy terms (partial match)', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Only seed one matching term — "Water Access" exists but "Nonexistent" does not
    const { termRecords } = await seedProposalTaxonomy(
      ['Water Access'],
      onTestFinished,
    );

    await injectInstanceCategories(instance.instance.id, [
      {
        id: 'cat-1',
        label: 'Nonexistent Category',
        description: 'No matching taxonomy term',
      },
      {
        id: 'cat-2',
        label: 'Water Access',
        description: 'Water access proposals',
      },
    ]);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getCategories({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toEqual(
      expect.objectContaining({
        id: termRecords[0]!.id,
        name: 'Water Access',
        termUri: 'water-access',
      }),
    );
  });

  it('lists the category choices of the forms its phases and proposals use after config.categories, once each', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    const { termRecords } = await seedProposalTaxonomy(
      ['Coastal Restoration', 'Youth Sports', 'Public Art'],
      onTestFinished,
    );
    await injectInstanceCategories(instanceId, [
      { id: 'cat-1', label: 'Coastal Restoration', description: '' },
    ]);

    const phaseForm = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Phase form',
      schema: multipleCategoryForm([
        'Youth Sports',
        'Coastal Restoration',
        'Youth Sports',
      ]),
    });
    await testData.setPhaseFormSchemaId({
      instanceId,
      phaseId: firstPhaseId(setup.instance.instance.instanceData),
      formSchemaId: phaseForm.id,
    });
    const proposalForm = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Earlier form',
      schema: singleCategoryForm(['Public Art']),
    });
    await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instanceId,
      proposalData: { title: 'Mural' },
      formSchemaId: proposalForm.id,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getCategories({
      processInstanceId: instanceId,
    });

    expect(result.items).toEqual([
      expect.objectContaining({ id: termRecords[0]!.id }),
      expect.objectContaining({ id: termRecords[1]!.id }),
      expect.objectContaining({ id: termRecords[2]!.id }),
    ]);
  });

  it('lists the category choices of a phase form when config.categories is empty', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    const { termRecords } = await seedProposalTaxonomy(
      ['Wetland Trails'],
      onTestFinished,
    );
    const form = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Phase form',
      schema: singleCategoryForm(['Wetland Trails']),
    });
    await testData.setPhaseFormSchemaId({
      instanceId,
      phaseId: firstPhaseId(setup.instance.instance.instanceData),
      formSchemaId: form.id,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getCategories({
      processInstanceId: instanceId,
    });

    expect(result.items).toEqual([
      expect.objectContaining({
        id: termRecords[0]!.id,
        name: 'Wetland Trails',
      }),
    ]);
  });

  it('leaves out the choices of the form that a leftover pointer of a phase row names', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    await seedProposalTaxonomy(['Pointer Gardens'], onTestFinished);
    const form = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Pointed form',
      schema: singleCategoryForm(['Pointer Gardens']),
    });
    await setStalePhaseFormKey({
      instanceId,
      phaseId: firstPhaseId(setup.instance.instance.instanceData),
      formSchemaId: form.id,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getCategories({
      processInstanceId: instanceId,
    });

    expect(result.items).toEqual([]);
  });

  it('leaves out the choices of a form no phase or proposal uses, and a phase form with no category', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    await seedProposalTaxonomy(['Night Markets'], onTestFinished);
    // The form of a deleted phase stays behind with no phase pointing at it.
    await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Deleted phase form',
      schema: singleCategoryForm(['Night Markets']),
    });
    const noCategoryForm = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Phase form',
      schema: { type: 'object', properties: {} },
    });
    await testData.setPhaseFormSchemaId({
      instanceId,
      phaseId: firstPhaseId(setup.instance.instance.instanceData),
      formSchemaId: noCategoryForm.id,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getCategories({
      processInstanceId: instanceId,
    });

    expect(result.items).toEqual([]);
  });

  it('lists the choices of a form that two phases use once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    const { termRecords } = await seedProposalTaxonomy(
      ['Bike Lanes'],
      onTestFinished,
    );
    const form = await testData.createFormSchema({
      processInstanceId: instanceId,
      name: 'Shared form',
      schema: singleCategoryForm(['Bike Lanes']),
    });
    for (const phaseId of phaseIds(setup.instance.instance.instanceData)) {
      await testData.setPhaseFormSchemaId({
        instanceId,
        phaseId,
        formSchemaId: form.id,
      });
    }

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getCategories({
      processInstanceId: instanceId,
    });

    expect(result.items).toEqual(
      termRecords.map(({ id }) =>
        expect.objectContaining({ id, name: 'Bike Lanes' }),
      ),
    );
  });

  it('refuses with a conflict when a phase links two proposal forms', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await createDecisionWithTwoProposalForms({
      testData,
      termLabel: 'Tool Library',
      onTestFinished,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.getCategories({ processInstanceId: instanceId }),
    ).rejects.toMatchObject({ cause: { name: 'ConflictError' } });
  });

  it('refuses a caller with no access with the access error, not the conflict, when a phase links two proposal forms', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await createDecisionWithTwoProposalForms({
      testData,
      termLabel: 'Seed Library',
      onTestFinished,
    });
    const outsiderUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [],
    });
    await db
      .delete(organizationUsers)
      .where(eq(organizationUsers.authUserId, outsiderUser.authUserId));

    const [signedOutCaller, outsiderCaller] = await Promise.all([
      createTestContextWithSession(null).then(createCaller),
      createAuthenticatedCaller(outsiderUser.email),
    ]);

    for (const caller of [signedOutCaller, outsiderCaller]) {
      await expect(
        caller.decision.getCategories({ processInstanceId: instanceId }),
      ).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError', statusCode: 403 },
      });
    }
  });

  it('fails with a validation error when a linked proposal form does not parse, after the access check', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instanceId = setup.instance.instance.id;
    await seedProposalTaxonomy(['Repair Cafe'], onTestFinished);
    await injectInstanceCategories(instanceId, [
      { id: 'cat-1', label: 'Repair Cafe', description: 'Repair proposals' },
    ]);
    const malformed = await insertFormSchema({
      processInstanceId: instanceId,
      name: 'Malformed form',
      schema: { type: 'object', properties: 'not an object' },
    });
    await insertPhaseFormLink({
      instanceId,
      phaseId: 'initial',
      formSchemaId: malformed.id,
    });

    const [caller, signedOutCaller] = await Promise.all([
      createAuthenticatedCaller(setup.userEmail),
      createTestContextWithSession(null).then(createCaller),
    ]);

    await expect(
      caller.decision.getCategories({ processInstanceId: instanceId }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    await expect(
      signedOutCaller.decision.getCategories({ processInstanceId: instanceId }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('should return empty array when instance has no config.categories', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Seed taxonomy so we can confirm it's not about missing taxonomy
    await seedProposalTaxonomy(['Digital Literacy'], onTestFinished);

    // Don't inject any categories — instanceData has no config.categories

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getCategories({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toEqual([]);
  });

  it('should return empty array when no categories match any taxonomy terms', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Seed taxonomy with terms that won't match our categories
    await seedProposalTaxonomy(['Urban Planning'], onTestFinished);

    await injectInstanceCategories(instance.instance.id, [
      {
        id: 'cat-1',
        label: 'Completely Different Category',
        description: 'No matching taxonomy term exists',
      },
    ]);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getCategories({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toEqual([]);
  });

  it('should handle special characters in category labels via termUri conversion', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // The termUri for "Health & Wellness" via the strict slugify helper:
    // "Health & Wellness" -> "health-and-wellness" (& folded to "and").
    const { termRecords } = await seedProposalTaxonomy(
      ['Health & Wellness'],
      onTestFinished,
    );
    const expectedTermUri = 'health-and-wellness';

    await injectInstanceCategories(instance.instance.id, [
      {
        id: 'cat-1',
        label: 'Health & Wellness',
        description: 'Health and wellness proposals',
      },
    ]);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.getCategories({
      processInstanceId: instance.instance.id,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toEqual(
      expect.objectContaining({
        id: termRecords[0]!.id,
        name: 'Health & Wellness',
        termUri: expectedTermUri,
      }),
    );
  });

  it('returns the categories of a wizard-created instance with no process template', async ({
    task,
    onTestFinished,
  }) => {
    const [{ created, caller }, { termRecords }] = await Promise.all([
      createWizardDraft(task, onTestFinished),
      seedProposalTaxonomy(['Water Access'], onTestFinished),
    ]);

    await injectInstanceCategories(created.processInstance.id, [
      {
        id: 'cat-1',
        label: 'Water Access',
        description: 'Water access proposals',
      },
    ]);

    const result = await caller.decision.getCategories({
      processInstanceId: created.processInstance.id,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toEqual(
      expect.objectContaining({ id: termRecords[0]!.id, name: 'Water Access' }),
    );
  });
});

describeDecisionAccessTierGating('getCategories', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.noJwt();

      await expectPassesAccessTierGate(
        caller.decision.getCategories({
          processInstanceId: instance.instance.id,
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
      const instance = setup.instance;

      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.getCategories({
          processInstanceId: instance.instance.id,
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
      const instance = setup.instance;

      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.getCategories({
          processInstanceId: instance.instance.id,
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
      const instance = setup.instance;

      const caller = await callers.networkJwt(setup.userEmail);

      await expectPassesAccessTierGate(
        caller.decision.getCategories({
          processInstanceId: instance.instance.id,
        }),
      );
    },
  ),
});
