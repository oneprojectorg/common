import { RejectionReason } from '@op/core/decisions';
import { Events } from '@op/events';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { buildOutboxEvent } from './buildOutboxEvent';

describe('buildOutboxEvent', () => {
  it('builds a typed Inngest event from a proposalComment row', () => {
    const id = randomUUID();
    const payload = {
      postId: randomUUID(),
      proposalId: randomUUID(),
      authorProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.proposalCommentPosted.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.proposalCommentPosted.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a comment/posted row', () => {
    const id = randomUUID();
    const payload = {
      postId: randomUUID(),
      parentPostId: randomUUID(),
      authorProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.commentPosted.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.commentPosted.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a post/reaction-added row', () => {
    const id = randomUUID();
    const payload = {
      sourceProfileId: randomUUID(),
      postId: randomUUID(),
      reactionId: randomUUID(),
      reactionType: 'like',
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.postReactionAdded.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.postReactionAdded.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a review/revision-requested row', () => {
    const id = randomUUID();
    const payload = {
      assignmentId: randomUUID(),
      revisionRequestId: randomUUID(),
      sourceProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.reviewRevisionRequested.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.reviewRevisionRequested.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a review/proposal-revision-submitted row', () => {
    const id = randomUUID();
    const payload = {
      proposalId: randomUUID(),
      proposalHistoryId: randomUUID(),
      revisionRequestIds: [randomUUID()],
      sourceProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.reviewProposalRevisionSubmitted.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.reviewProposalRevisionSubmitted.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a proposal/submitted row', () => {
    const id = randomUUID();
    const payload = {
      proposalId: randomUUID(),
      sourceProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.proposalSubmitted.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.proposalSubmitted.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a proposal/rejected row', () => {
    const id = randomUUID();
    const payload = {
      proposalId: randomUUID(),
      reason: RejectionReason.INELIGIBLE,
      note: 'Outside the fund area.',
      actorAuthUserId: randomUUID(),
      sourceProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.proposalRejected.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.proposalRejected.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a proposal/merged row', () => {
    const id = randomUUID();
    const payload = {
      relationshipId: randomUUID(),
      actorAuthUserId: randomUUID(),
      sourceProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.proposalMerged.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.proposalMerged.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a decision/update-posted row', () => {
    const id = randomUUID();
    const payload = {
      postId: randomUUID(),
      targetProfileId: randomUUID(),
      authorProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.decisionUpdatePosted.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.decisionUpdatePosted.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a decision/phase-transitioned row', () => {
    const id = randomUUID();
    const payload = {
      processInstanceId: randomUUID(),
      fromPhaseId: 'submission',
      toPhaseId: 'review',
      transitionHistoryId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.phaseTransitioned.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.phaseTransitioned.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a decision/manual-selections-confirmed row', () => {
    const id = randomUUID();
    const payload = {
      processInstanceId: randomUUID(),
      fromPhaseId: 'submission',
      toPhaseId: 'review',
      transitionHistoryId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.manualSelectionsConfirmed.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.manualSelectionsConfirmed.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a decision/results-notified row', () => {
    const id = randomUUID();
    const payload = {
      processInstanceId: randomUUID(),
      processResultId: randomUUID(),
      transitionHistoryId: randomUUID(),
      previousPhaseId: 'review',
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.decisionResultsNotified.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.decisionResultsNotified.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a content/flagged row', () => {
    const id = randomUUID();
    const payload = {
      itemType: 'post',
      itemId: randomUUID(),
      moderationFlagId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.contentFlagged.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.contentFlagged.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a profile/invites-sent row', () => {
    const id = randomUUID();
    const payload = {
      senderProfileId: randomUUID(),
      inviteIds: [randomUUID()],
      invitations: [
        {
          email: 'invitee@example.com',
          inviterName: 'Inviter',
          profileName: 'Shade Trees',
          inviteUrl: 'https://example.com/invite',
        },
      ],
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.profileInviteSent.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.profileInviteSent.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a proposal/followed row', () => {
    const id = randomUUID();
    const payload = {
      followerProfileId: randomUUID(),
      proposalProfileId: randomUUID(),
      proposalId: randomUUID(),
      relationshipId: randomUUID(),
    };

    expect(
      buildOutboxEvent({
        id,
        eventName: Events.proposalFollowed.name,
        payload,
      }),
    ).toEqual({ id, name: Events.proposalFollowed.name, data: payload });
  });

  it('builds a typed Inngest event from a profile/followed row', () => {
    const id = randomUUID();
    const payload = {
      followerProfileId: randomUUID(),
      followedProfileId: randomUUID(),
      relationshipId: randomUUID(),
    };

    expect(
      buildOutboxEvent({
        id,
        eventName: Events.profileFollowed.name,
        payload,
      }),
    ).toEqual({ id, name: Events.profileFollowed.name, data: payload });
  });

  it('builds a typed Inngest event from a decision/joined row', () => {
    const id = randomUUID();
    const payload = {
      decisionProfileId: randomUUID(),
      joinedProfileId: randomUUID(),
      inviteId: randomUUID(),
    };

    expect(
      buildOutboxEvent({
        id,
        eventName: Events.decisionJoined.name,
        payload,
      }),
    ).toEqual({ id, name: Events.decisionJoined.name, data: payload });
  });

  it('throws on an event name the relay does not know', () => {
    expect(() =>
      buildOutboxEvent({
        id: randomUUID(),
        eventName: 'unknown/event',
        payload: {},
      }),
    ).toThrow(/unknown\/event/);
  });

  it('throws on a payload that fails the event schema', () => {
    expect(() =>
      buildOutboxEvent({
        id: randomUUID(),
        eventName: Events.proposalCommentPosted.name,
        payload: { postId: 'not-a-uuid' },
      }),
    ).toThrow();
  });
});
