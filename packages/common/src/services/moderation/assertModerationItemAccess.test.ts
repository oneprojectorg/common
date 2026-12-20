import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ModerationFlagStatus,
  ModerationItemType,
  ModerationSource,
  ProposalStatus,
  Visibility,
  moderationFlags,
  proposals,
} from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { NotFoundError, UnauthorizedError } from '../../utils';
import { assertModerationItemAccess } from './assertModerationItemAccess';

type TestContext = {
  task: { id: string };
  onTestFinished: (fn: () => void | Promise<void>) => void;
};

/** A submitted proposal, its author, a member with process read only, and the process admin. */
const createProposalSetup = async ({
  context,
  visibility,
}: {
  context: TestContext;
  visibility: Visibility;
}) => {
  const testData = new TestDecisionsDataManager(
    context.task.id,
    context.onTestFinished,
  );
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const { instance } = setup;
  const [author, member] = await Promise.all([
    testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    }),
    testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    }),
  ]);
  const proposal = await testData.createProposal({
    userEmail: author.email,
    processInstanceId: instance.instance.id,
    proposalData: { title: 'A proposal to flag' },
    status: ProposalStatus.SUBMITTED,
  });
  await db
    .update(proposals)
    .set({ visibility })
    .where(eq(proposals.id, proposal.id));

  return { proposal, author, member, admin: setup.user };
};

// Opens an active flag the way an upheld provider verdict would.
const openFlag = async ({
  context,
  proposalId,
}: {
  context: TestContext;
  proposalId: string;
}) => {
  context.onTestFinished(async () => {
    await db
      .delete(moderationFlags)
      .where(eq(moderationFlags.itemId, proposalId));
  });
  await db.insert(moderationFlags).values({
    itemType: ModerationItemType.PROPOSAL,
    itemId: proposalId,
    status: ModerationFlagStatus.FLAGGED,
    source: ModerationSource.AUTOMATED,
    reason: 'integration-test verdict',
  });
};

describe.concurrent('assertModerationItemAccess for a proposal', () => {
  it('refuses a proposal that does not exist', async () => {
    await expect(
      assertModerationItemAccess({
        itemType: 'proposal',
        itemId: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('lets a member of the process flag a visible proposal, and refuses a caller with no session', async (context) => {
    const { proposal, member } = await createProposalSetup({
      context,
      visibility: Visibility.VISIBLE,
    });

    await expect(
      assertModerationItemAccess({
        itemType: 'proposal',
        itemId: proposal.id,
        user: member.user,
      }),
    ).resolves.toBeUndefined();
    await expect(
      assertModerationItemAccess({ itemType: 'proposal', itemId: proposal.id }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('hides a hidden proposal from a member, and lets its author and the process admin flag it', async (context) => {
    const { proposal, author, member, admin } = await createProposalSetup({
      context,
      visibility: Visibility.HIDDEN,
    });
    const assertAccess = (user: typeof admin) =>
      assertModerationItemAccess({
        itemType: 'proposal',
        itemId: proposal.id,
        user,
      });

    await expect(assertAccess(member.user)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(assertAccess(author.user)).resolves.toBeUndefined();
    await expect(assertAccess(admin)).resolves.toBeUndefined();
  });

  it('hides an already flagged proposal from a member, and lets its author and the process admin flag it', async (context) => {
    const { proposal, author, member, admin } = await createProposalSetup({
      context,
      visibility: Visibility.VISIBLE,
    });
    await openFlag({ context, proposalId: proposal.id });
    const assertAccess = (user: typeof admin) =>
      assertModerationItemAccess({
        itemType: 'proposal',
        itemId: proposal.id,
        user,
      });

    await expect(assertAccess(member.user)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(assertAccess(author.user)).resolves.toBeUndefined();
    await expect(assertAccess(admin)).resolves.toBeUndefined();
  });
});
