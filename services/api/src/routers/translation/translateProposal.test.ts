import { mockCollab, textFragment } from '@op/collab/testing';
import { parseProposalData } from '@op/common';
import {
  TestDecisionsDataManager,
  TestTranslationDataManager,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  contentTranslations,
  ProposalStatus,
  proposals,
  ProcessStatus,
} from '@op/db/schema';
import { like } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { appRouter } from '..';
import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { mockTranslateText } from '../../test/mocks/deepl';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

// openProcedure admits every tier past the gate; service-layer fail-closed is
// covered by the describe block below.
describeAccessTierGating('translation.translateProposal', {
  noJwt: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectPassesAccessTierGate(
        caller.translation.translateProposal({
          profileId: '00000000-0000-0000-0000-000000000000',
          targetLocale: 'en',
        }),
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectPassesAccessTierGate(
        caller.translation.translateProposal({
          profileId: '00000000-0000-0000-0000-000000000000',
          targetLocale: 'en',
        }),
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'admits out-of-network user-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectPassesAccessTierGate(
        caller.translation.translateProposal({
          profileId: '00000000-0000-0000-0000-000000000000',
          targetLocale: 'en',
        }),
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.translation.translateProposal({
          profileId: '00000000-0000-0000-0000-000000000000',
          targetLocale: 'en',
        }),
      );
    },
  ),
});

describe('translation.translateProposal', () => {
  it('should let a no-JWT visitor translate a proposal on a public decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instances[0];
    if (!instance) {
      throw new Error('No instance created');
    }

    // Submitted (not draft): a draft is visible only to proposal-level
    // grantees, so a public visitor must read a submitted proposal.
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Public Garden Project' },
      status: ProposalStatus.SUBMITTED,
    });

    // Open the decision to visitors: GLOBAL_USER_PUBLIC gets the Public role
    // (decisions READ), which a no-JWT caller resolves to via the sentinel.
    await testData.makeDecisionPublic(instance.profileId);

    const proposalId = proposal.id;
    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(
          like(contentTranslations.contentKey, `proposal:${proposalId}:%`),
        );
    });

    const visitorCaller = createCaller(
      await createTestContextWithSession(null),
    );

    const result = await visitorCaller.translation.translateProposal({
      profileId: proposal.profileId,
      targetLocale: 'es',
    });

    expect(result.targetLocale).toBe('es');
    expect(result.translated.title).toBe('[ES] Public Garden Project');
  });

  it('should reject a no-JWT visitor on a non-public proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instances[0];
    if (!instance) {
      throw new Error('No instance created');
    }

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Private Proposal' },
    });

    // No make-public grant: GLOBAL_USER_PUBLIC has no decisions:READ on this
    // decision, so the service must fail closed past the open tier gate.
    const visitorCaller = createCaller(
      await createTestContextWithSession(null),
    );

    await expect(
      visitorCaller.translation.translateProposal({
        profileId: proposal.profileId,
        targetLocale: 'es',
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });
  });

  it('should translate proposal title and body content', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create proposal with collaborationDocId (no description → keeps the doc)
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Community Garden Project' },
    });

    // Set up a mock TipTap document for the collaboration doc
    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };
    mockCollab.setDocResponse(collaborationDocId, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'A proposal for a garden' }],
        },
      ],
    });

    // Clean up translations inserted by translateBatch's cache-through
    const proposalId = proposal.id;
    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(
          like(contentTranslations.contentKey, `proposal:${proposalId}:%`),
        );
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.translation.translateProposal({
      profileId: proposal.profileId,
      targetLocale: 'es',
    });

    expect(result).toEqual({
      targetLocale: 'es',
      sourceLocale: 'EN',
      translated: {
        title: '[ES] Community Garden Project',
        default: '[ES] <p>A proposal for a garden</p>',
      },
    });

    // Verify what was sent to DeepL (mapped from 'es' → 'ES'). DeepL is called
    // once per text so batch size can't exceed its per-request cap.
    expect(mockTranslateText).toHaveBeenCalledWith(
      'Community Garden Project',
      null,
      'ES',
      expect.objectContaining({ tagHandling: 'html' }),
    );
    expect(mockTranslateText).toHaveBeenCalledWith(
      '<p>A proposal for a garden</p>',
      null,
      'ES',
      expect.objectContaining({ tagHandling: 'html' }),
    );
  });

  it('should translate the title as plain text, not its HTML fragment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: {
        type: 'object',
        'x-field-order': ['title', 'summary'],
        properties: {
          title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
          summary: {
            type: 'string',
            title: 'Summary',
            'x-format': 'long-text',
          },
        },
      },
    });

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      // A stale saved title: the document fragment is what the reader sees.
      proposalData: { title: 'Old Title' },
    });

    const { collaborationDocId } = parseProposalData(proposal.proposalData);
    if (!collaborationDocId) {
      throw new Error('Proposal has no collaboration document');
    }
    mockCollab.setDocFragmentResponses(collaborationDocId, {
      title: textFragment('Community Garden'),
      summary: textFragment('Fresh food for neighbours'),
    });

    const proposalId = proposal.id;
    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(
          like(contentTranslations.contentKey, `proposal:${proposalId}:%`),
        );
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.translation.translateProposal({
      profileId: proposal.profileId,
      targetLocale: 'es',
    });

    expect(result.translated.title).toBe('[ES] Community Garden');
    expect(result.translated.summary).toMatch(/^\[ES\] <p[^>]*>Fresh food/);
    // The title fragment's HTML is never sent; the summary's is.
    expect(mockTranslateText).not.toHaveBeenCalledWith(
      expect.stringMatching(/<p[^>]*>Community Garden</),
      null,
      'ES',
      expect.anything(),
    );
  });

  it('should return cached title without calling DeepL for it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const translationData = new TestTranslationDataManager(onTestFinished);

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Community Garden Project' },
    });

    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };
    mockCollab.setDocResponse(collaborationDocId, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'A proposal for a garden' }],
        },
      ],
    });

    // Pre-seed the title translation in the cache
    await translationData.seedTranslation({
      contentKey: `proposal:${proposal.id}:title`,
      sourceText: 'Community Garden Project',
      translatedText: '[ES-CACHED] Community Garden Project',
      sourceLocale: 'EN',
      targetLocale: 'ES',
    });

    // Clean up translations inserted by translateBatch for the body
    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(
          like(contentTranslations.contentKey, `proposal:${proposal.id}:%`),
        );
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.translation.translateProposal({
      profileId: proposal.profileId,
      targetLocale: 'es',
    });

    // Title comes from cache ([ES-CACHED] prefix), body goes through DeepL ([ES] prefix)
    expect(result).toEqual({
      targetLocale: 'es',
      sourceLocale: 'EN',
      translated: {
        title: '[ES-CACHED] Community Garden Project',
        default: '[ES] <p>A proposal for a garden</p>',
      },
    });

    // Only the body (cache miss) should have been sent to DeepL
    expect(mockTranslateText).toHaveBeenCalledWith(
      '<p>A proposal for a garden</p>',
      null,
      'ES',
      expect.objectContaining({ tagHandling: 'html' }),
    );
  });

  it('should skip DeepL entirely when all entries are cached', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const translationData = new TestTranslationDataManager(onTestFinished);

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Fully Cached Proposal' },
    });

    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };
    mockCollab.setDocResponse(collaborationDocId, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Already translated body' }],
        },
      ],
    });

    // Pre-seed both title and body in the cache
    await translationData.seedTranslation({
      contentKey: `proposal:${proposal.id}:title`,
      sourceText: 'Fully Cached Proposal',
      translatedText: '[ES-CACHED] Fully Cached Proposal',
      sourceLocale: 'EN',
      targetLocale: 'ES',
    });

    await translationData.seedTranslation({
      contentKey: `proposal:${proposal.id}:default`,
      sourceText: '<p>Already translated body</p>',
      translatedText: '[ES-CACHED] <p>Already translated body</p>',
      sourceLocale: 'EN',
      targetLocale: 'ES',
    });

    // Clean up translations
    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(
          like(contentTranslations.contentKey, `proposal:${proposal.id}:%`),
        );
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.translation.translateProposal({
      profileId: proposal.profileId,
      targetLocale: 'es',
    });

    // All values have the [ES-CACHED] prefix from the seeded cache rows.
    // If DeepL had been called, the mock would produce [ES] prefixes instead,
    // so the result itself proves the cache was used exclusively.
    expect(result).toEqual({
      targetLocale: 'es',
      sourceLocale: 'EN',
      translated: {
        title: '[ES-CACHED] Fully Cached Proposal',
        default: '[ES-CACHED] <p>Already translated body</p>',
      },
    });
  });

  it('should translate legacy proposals with HTML description (no TipTap doc)', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a legacy proposal with description instead of collaborationDocId
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Legacy Proposal',
        description: '<p>Old-style HTML content</p>',
      },
    });

    // Clean up translations
    const proposalId = proposal.id;
    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(
          like(contentTranslations.contentKey, `proposal:${proposalId}:%`),
        );
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.translation.translateProposal({
      profileId: proposal.profileId,
      targetLocale: 'es',
    });

    expect(result).toEqual({
      targetLocale: 'es',
      sourceLocale: 'EN',
      translated: {
        title: '[ES] Legacy Proposal',
        default: '[ES] <p>Old-style HTML content</p>',
      },
    });

    expect(mockTranslateText).toHaveBeenCalledWith(
      'Legacy Proposal',
      null,
      'ES',
      expect.objectContaining({ tagHandling: 'html' }),
    );
    expect(mockTranslateText).toHaveBeenCalledWith(
      '<p>Old-style HTML content</p>',
      null,
      'ES',
      expect.objectContaining({ tagHandling: 'html' }),
    );
  });

  it('should translate template field titles, descriptions, and dropdown options', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const proposalTemplate = {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          title: 'Project Category',
          description: 'Select the category for your proposal',
          'x-format': 'select',
          oneOf: [
            { const: 'infrastructure', title: 'Infrastructure' },
            { const: 'education', title: 'Education' },
            { const: 'health', title: 'Health Services' },
          ],
        },
        summary: {
          type: 'string',
          title: 'Executive Summary',
          description: 'Brief overview of your proposal',
          'x-format': 'textarea',
        },
      },
    };

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Template Fields Test' },
    });

    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };
    mockCollab.setDocResponse(collaborationDocId, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Body content' }],
        },
      ],
    });

    const proposalId = proposal.id;
    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(
          like(contentTranslations.contentKey, `proposal:${proposalId}:%`),
        );
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.translation.translateProposal({
      profileId: proposal.profileId,
      targetLocale: 'es',
    });

    // Verify template field titles are translated
    expect(result.translated['field_title:category']).toBe(
      '[ES] Project Category',
    );
    expect(result.translated['field_title:summary']).toBe(
      '[ES] Executive Summary',
    );

    // Verify template field descriptions are translated
    expect(result.translated['field_desc:category']).toBe(
      '[ES] Select the category for your proposal',
    );
    expect(result.translated['field_desc:summary']).toBe(
      '[ES] Brief overview of your proposal',
    );

    // Verify dropdown option labels are translated
    expect(result.translated['option:category:infrastructure']).toBe(
      '[ES] Infrastructure',
    );
    expect(result.translated['option:category:education']).toBe(
      '[ES] Education',
    );
    expect(result.translated['option:category:health']).toBe(
      '[ES] Health Services',
    );

    // Verify standard fields are still present
    expect(result.translated['title']).toBe('[ES] Template Fields Test');
    expect(result.sourceLocale).toBe('EN');
    expect(result.targetLocale).toBe('es');
  });

  it('should preserve multi-category structure when translating categories', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Multi Category Proposal',
      },
    });

    const proposalData = proposal.proposalData as Record<string, unknown>;
    await db
      .update(proposals)
      .set({
        proposalData: {
          ...proposalData,
          category: ['Housing', 'Transit'],
        },
      })
      .where(eq(proposals.id, proposal.id));

    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };
    mockCollab.setDocResponse(collaborationDocId, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Body content' }],
        },
      ],
    });

    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(
          like(contentTranslations.contentKey, `proposal:${proposal.id}:%`),
        );
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.translation.translateProposal({
      profileId: proposal.profileId,
      targetLocale: 'es',
    });

    expect(result.translated.category).toEqual([
      '[ES] Housing',
      '[ES] Transit',
    ]);
  });

  it('should use cached template field translations without calling DeepL', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const translationData = new TestTranslationDataManager(onTestFinished);

    const proposalTemplate = {
      type: 'object',
      properties: {
        region: {
          type: 'string',
          title: 'Target Region',
          'x-format': 'text',
        },
      },
    };

    const setup = await testData.createDecisionSetup({
      status: ProcessStatus.PUBLISHED,
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate,
    });

    const instance = setup.instance;

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Cached Template Test' },
    });

    const { collaborationDocId } = proposal.proposalData as {
      collaborationDocId: string;
    };
    mockCollab.setDocResponse(collaborationDocId, {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Some body' }],
        },
      ],
    });

    // Pre-seed the field title translation in the cache
    await translationData.seedTranslation({
      contentKey: `proposal:${proposal.id}:field_title:region`,
      sourceText: 'Target Region',
      translatedText: '[ES-CACHED] Target Region',
      sourceLocale: 'EN',
      targetLocale: 'ES',
    });

    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(
          like(contentTranslations.contentKey, `proposal:${proposal.id}:%`),
        );
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.translation.translateProposal({
      profileId: proposal.profileId,
      targetLocale: 'es',
    });

    // Field title should come from cache
    expect(result.translated['field_title:region']).toBe(
      '[ES-CACHED] Target Region',
    );

    // Title and body should go through DeepL mock
    expect(result.translated['title']).toBe('[ES] Cached Template Test');
  });
});
