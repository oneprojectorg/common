import { collectPersonalData } from '@op/common';
import {
  TestDecisionsDataManager,
  deleteCollaborationDocument,
  textFragment,
  writeProposalDocument,
} from '@op/common/testing';
import {
  type FakeTipTapCloud,
  installFakeTipTapCloud,
} from '@op/common/testing/mocks/tiptapCloud';
import { db, eq } from '@op/db/client';
import {
  CollaborationDocumentVersionKind,
  attachments,
  customFormSubmissions,
  customForms,
  objectsInStorage,
  postReactions,
  posts,
  ProposalStatus,
  proposals,
  users,
} from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';

describeAccessTierGating('account.exportPersonalData', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();

    await expectFailsAccessTierGate(
      caller.account.exportPersonalData(),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.account.exportPersonalData(),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'admits an out-of-network account holder',
    async ({ callers }) => {
      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(caller.account.exportPersonalData());
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits an in-network account holder',
    async ({ callers }) => {
      const caller = await callers.networkJwt();

      await expectPassesAccessTierGate(caller.account.exportPersonalData());
    },
  ),
});

// A document without a row is on TipTap Cloud: the fake behind `fetch`
// answers for it, since tests cannot reach the real service.
let tipTapCloud: FakeTipTapCloud;
beforeAll(() => {
  tipTapCloud = installFakeTipTapCloud();
});
afterAll(() => {
  tipTapCloud.restore();
});

describe.concurrent('collectPersonalData', () => {
  // Inserted directly: `createPostOnProfile` writes under the current profile.
  const writePost = async (profileId: string, content: string) => {
    const [post] = await db
      .insert(posts)
      .values({ content, profileId })
      .returning();

    if (!post) {
      throw new Error('Test setup: failed to insert post');
    }

    return post;
  };

  const writeAttachment = async (profileId: string, fileName: string) => {
    const [storageObject] = await db
      .insert(objectsInStorage)
      .values({
        bucketId: 'assets',
        name: `personal-data-export-test/${randomUUID()}`,
      })
      .returning();

    if (!storageObject) {
      throw new Error('Test setup: failed to insert storage object');
    }

    const [attachment] = await db
      .insert(attachments)
      .values({
        storageObjectId: storageObject.id,
        fileName,
        mimeType: 'text/plain',
        profileId,
      })
      .returning();

    if (!attachment) {
      throw new Error('Test setup: failed to insert attachment');
    }

    return attachment;
  };

  const createParticipant = async (
    testData: TestDecisionsDataManager,
    organization: { id: string },
    instanceProfileId: string,
  ) => {
    const member = await testData.createMemberUser({
      organization,
      instanceProfileIds: [instanceProfileId],
    });

    await db
      .update(users)
      .set({ currentProfileId: member.profileId })
      .where(eq(users.authUserId, member.authUserId));

    return member;
  };

  const writeFormSubmission = async (
    profileId: string,
    data: Record<string, unknown>,
  ) => {
    const [form] = await db
      .insert(customForms)
      .values({ profileId, name: `form-${profileId}`, schema: {} })
      .returning();

    if (!form) {
      throw new Error('Test setup: failed to insert custom form');
    }

    const [submission] = await db
      .insert(customFormSubmissions)
      .values({ customFormId: form.id, profileId, data })
      .returning();

    if (!submission) {
      throw new Error('Test setup: failed to insert custom form submission');
    }

    return submission;
  };

  it('holds the subject’s posts and none of another member’s', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const [subject, other] = await Promise.all([
      createParticipant(testData, setup.organization, setup.instance.profileId),
      createParticipant(testData, setup.organization, setup.instance.profileId),
    ]);

    const mine = await writePost(subject.profileId, 'mine');
    const theirs = await writePost(other.profileId, 'theirs');

    const file = await collectPersonalData({ authUserId: subject.authUserId });

    const exportedIds = file.posts.map(({ id }) => id);

    expect(exportedIds).toContain(mine.id);
    expect(exportedIds).not.toContain(theirs.id);
  });

  it('holds the subject’s reactions and none of another member’s', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const [subject, other] = await Promise.all([
      createParticipant(testData, setup.organization, setup.instance.profileId),
      createParticipant(testData, setup.organization, setup.instance.profileId),
    ]);

    // Both react to the same post, so only the reactor tells the rows apart.
    const post = await writePost(other.profileId, 'theirs');

    await db.insert(postReactions).values([
      { postId: post.id, profileId: subject.profileId, reactionType: 'like' },
      { postId: post.id, profileId: other.profileId, reactionType: 'heart' },
    ]);

    const file = await collectPersonalData({ authUserId: subject.authUserId });

    expect(file.postReactions).toEqual([
      expect.objectContaining({ postId: post.id, reactionType: 'like' }),
    ]);
  });

  it('holds the subject’s attachments and none of another member’s', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const [subject, other] = await Promise.all([
      createParticipant(testData, setup.organization, setup.instance.profileId),
      createParticipant(testData, setup.organization, setup.instance.profileId),
    ]);

    const mine = await writeAttachment(subject.profileId, 'mine.txt');
    const theirs = await writeAttachment(other.profileId, 'theirs.txt');

    const file = await collectPersonalData({ authUserId: subject.authUserId });

    const exportedIds = file.attachments.map(({ id }) => id);

    expect(exportedIds).toContain(mine.id);
    expect(exportedIds).not.toContain(theirs.id);
  });

  it('holds the proposals the subject submitted and none of another member’s', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const [subject, other] = await Promise.all([
      createParticipant(testData, setup.organization, setup.instance.profileId),
      createParticipant(testData, setup.organization, setup.instance.profileId),
    ]);

    const [mine, theirs] = await Promise.all([
      testData.createProposal({
        userEmail: subject.email,
        processInstanceId: setup.instance.instance.id,
        proposalData: { title: 'Mine', description: 'mine' },
      }),
      testData.createProposal({
        userEmail: other.email,
        processInstanceId: setup.instance.instance.id,
        proposalData: { title: 'Theirs', description: 'theirs' },
      }),
    ]);

    const file = await collectPersonalData({ authUserId: subject.authUserId });

    const exportedIds = file.proposals.map(({ id }) => id);

    expect(exportedIds).toContain(mine.id);
    expect(exportedIds).not.toContain(theirs.id);
  });

  it('holds the pinned document text and its title and budget, over the creation-time snapshot', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: {
        type: 'object',
        'x-field-order': ['title', 'budget', 'summary'],
        properties: {
          title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
          budget: {
            type: 'object',
            title: 'Budget',
            'x-format': 'money',
            properties: {
              amount: { type: 'number' },
              currency: { type: 'string', default: 'USD' },
            },
          },
          summary: {
            type: 'string',
            title: 'Summary',
            'x-format': 'long-text',
          },
        },
      },
    });
    const subject = await createParticipant(
      testData,
      setup.organization,
      setup.instance.profileId,
    );

    const proposal = await testData.createProposal({
      userEmail: subject.email,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Stale Title' },
    });

    const summary = textFragment('Pinned body');

    // The submit pins this version; the author edits the live document after.
    await writeProposalDocument({
      proposalId: proposal.id,
      values: {
        title: 'Pinned Title',
        budget: { amount: 500, currency: 'EUR' },
        summary,
      },
      versionKind: CollaborationDocumentVersionKind.SUBMITTED,
    });
    await writeProposalDocument({
      proposalId: proposal.id,
      values: { title: 'Live Title', summary: 'Live body' },
    });

    await db
      .update(proposals)
      .set({ status: ProposalStatus.SUBMITTED })
      .where(eq(proposals.id, proposal.id));

    const file = await collectPersonalData({ authUserId: subject.authUserId });

    const [exported] = file.proposals;

    expect(exported?.proposalData).toMatchObject({
      title: 'Pinned Title',
      budget: { amount: 500, currency: 'EUR' },
    });
    expect(exported?.proposalData).not.toHaveProperty('collaborationDocId');
    expect(exported?.proposalData).not.toHaveProperty(
      'collaborationDocVersionId',
    );
    expect(exported?.document).toEqual({
      type: 'json',
      fragments: expect.objectContaining({ summary }),
    });
  });

  it('marks a proposal document it could not fetch as unavailable rather than dropping it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const subject = await createParticipant(
      testData,
      setup.organization,
      setup.instance.profileId,
    );

    // A TipTap Cloud document (no row) that TipTap Cloud does not have: it
    // answers 404.
    const proposal = await testData.createProposal({
      userEmail: subject.email,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Missing Doc' },
    });
    await deleteCollaborationDocument({
      name: `proposal-${proposal.id}`,
    });

    const file = await collectPersonalData({ authUserId: subject.authUserId });

    expect(file.proposals[0]?.document).toEqual({ type: 'unavailable' });
  });

  it('reaches submissions filed against the subject’s own proposals, and stops there', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const [subject, other] = await Promise.all([
      createParticipant(testData, setup.organization, setup.instance.profileId),
      createParticipant(testData, setup.organization, setup.instance.profileId),
    ]);

    const [mine, theirs] = await Promise.all([
      testData.createProposal({
        userEmail: subject.email,
        processInstanceId: setup.instance.instance.id,
        proposalData: { title: 'Mine', description: 'mine' },
      }),
      testData.createProposal({
        userEmail: other.email,
        processInstanceId: setup.instance.instance.id,
        proposalData: { title: 'Theirs', description: 'theirs' },
      }),
    ]);

    const [onMyProposal, onTheirProposal] = await Promise.all([
      writeFormSubmission(mine.profileId, { answer: 'mine' }),
      writeFormSubmission(theirs.profileId, { answer: 'theirs' }),
    ]);

    const file = await collectPersonalData({ authUserId: subject.authUserId });

    const exportedIds = file.customFormSubmissions.map(({ id }) => id);

    expect(exportedIds).toContain(onMyProposal.id);
    expect(exportedIds).not.toContain(onTheirProposal.id);
    expect(file.customFormSubmissions[0]).not.toHaveProperty('customFormId');
    expect(file.profile).toBeTruthy();
    expect(file.profile).not.toHaveProperty('id');
  });

  it('exports the account alone when the subject has no personal profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });

    await db
      .update(users)
      .set({ profileId: null })
      .where(eq(users.authUserId, setup.user.id));

    const file = await collectPersonalData({ authUserId: setup.user.id });

    expect(file.user.email).toBeTruthy();
    expect(file.profile).toBeNull();
    expect(file.individual).toBeNull();
    expect(file.posts).toEqual([]);
    expect(file.proposals).toEqual([]);
    expect(file.customFormSubmissions).toEqual([]);
    expect(file.truncatedSections).toEqual([]);
  });

  it('leaves our own bookkeeping out of the account section', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });

    const file = await collectPersonalData({ authUserId: setup.user.id });

    expect(file.user).not.toHaveProperty('id');
    expect(file.user).not.toHaveProperty('authUserId');
    expect(file.user).not.toHaveProperty('lastOrgId');
    expect(file.user).not.toHaveProperty('currentProfileId');
    expect(file.user).not.toHaveProperty('profileId');
  });
});
