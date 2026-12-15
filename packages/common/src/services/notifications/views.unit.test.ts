import { Events } from '@op/events';
import { describe, expect, it } from 'vitest';

import {
  COMMENT_POSTED,
  CONTENT_FLAGGED,
  DECISION_UPDATE_POSTED,
  PHASE_TRANSITIONED,
  PROPOSAL_ADVANCED,
  PROPOSAL_RESULT_ANNOUNCED,
  REACTION_ADDED,
  RESULTS_ANNOUNCED,
  REVIEW_REMINDER,
  REVISION_REQUESTED,
  REVISION_SUBMITTED,
  getNotificationView,
  getPostPath,
  getProposalPath,
  PROPOSAL_COMMENT_POSTED,
  PROPOSAL_REJECTED,
  PROPOSAL_SUBMITTED,
  PROPOSAL_MERGED,
  PROFILE_INVITED,
  PROPOSAL_FOLLOWED,
  PROFILE_FOLLOWED,
  DECISION_JOINED,
} from './views';

const snapshot = {
  commenterName: 'Ada',
  proposalTitle: 'Shade trees',
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
  proposalProfileId: 'profile-1',
  commentExcerpt: 'Love this',
};

describe('getProposalPath', () => {
  it('builds the proposal page path from the decision slug and the proposal profile', () => {
    expect(
      getProposalPath({
        decisionSlug: 'neighbourhood-fund',
        proposalProfileId: 'profile-1',
      }),
    ).toBe('/decisions/neighbourhood-fund/proposal/profile-1');
  });
});

describe('notification views', () => {
  it('keys the proposal comment view on the event name the pipeline records', () => {
    expect(PROPOSAL_COMMENT_POSTED).toBe(Events.proposalCommentPosted.name);
  });

  it('has no view for an unknown verb', () => {
    expect(getNotificationView('unknown/verb')).toBeNull();
  });

  it('reads a proposal comment snapshot and links to the proposal', () => {
    const view = getNotificationView(PROPOSAL_COMMENT_POSTED);

    expect(view?.read(snapshot)).toEqual({
      snapshot,
      href: '/decisions/neighbourhood-fund/proposal/profile-1',
    });
  });

  it('gives no link when the decision slug is missing', () => {
    const view = getNotificationView(PROPOSAL_COMMENT_POSTED);

    expect(view?.read({ ...snapshot, decisionSlug: null })?.href).toBeNull();
  });

  it('rejects a snapshot that does not match the schema', () => {
    const view = getNotificationView(PROPOSAL_COMMENT_POSTED);

    expect(view?.read({ broken: true })).toBeNull();
  });
});

const replySnapshot = {
  commenterName: 'Ada',
  commentExcerpt: 'Happy to help',
  parentExcerpt: 'We are planting trees on Saturday',
  parentPostId: 'post-1',
  organizationSlug: null,
  decisionSlug: null,
  threadPostId: 'post-0',
};

describe('getPostPath', () => {
  it('builds the organization post page path from the slug and the post', () => {
    expect(
      getPostPath({
        organizationSlug: 'riverside-collective',
        postId: 'post-1',
      }),
    ).toBe('/profile/riverside-collective/posts/post-1');
  });
});

describe('reply notification view', () => {
  it('keys the reply view on the event name the pipeline records', () => {
    expect(COMMENT_POSTED).toBe(Events.commentPosted.name);
  });

  it('links a reply in an organization thread to the thread root post', () => {
    const snapshot = { ...replySnapshot, organizationSlug: 'riverside' };

    expect(getNotificationView(COMMENT_POSTED)?.read(snapshot)).toEqual({
      snapshot,
      href: '/profile/riverside/posts/post-0',
    });
  });

  it('links a reply on a decision update to the decision updates panel', () => {
    const snapshot = { ...replySnapshot, decisionSlug: 'neighbourhood-fund' };

    expect(getNotificationView(COMMENT_POSTED)?.read(snapshot)?.href).toBe(
      '/decisions/neighbourhood-fund?panel=updates',
    );
  });

  it('gives no link when the parent post has neither an organization nor a decision', () => {
    expect(
      getNotificationView(COMMENT_POSTED)?.read(replySnapshot)?.href,
    ).toBeNull();
  });
});

const reactionSnapshot = {
  reactorName: 'Ada',
  reactionType: 'like',
  postExcerpt: 'We are planting trees on Saturday',
  postId: 'post-1',
  organizationSlug: null,
  decisionSlug: null,
  proposalProfileId: null,
  threadPostId: 'post-1',
};

describe('reaction notification view', () => {
  const read = (snapshot: typeof reactionSnapshot | Record<string, unknown>) =>
    getNotificationView(REACTION_ADDED)?.read(snapshot);

  it('keys the reaction view on the event name the pipeline records', () => {
    expect(REACTION_ADDED).toBe(Events.postReactionAdded.name);
  });

  it('links a like on an organization post to the post page', () => {
    expect(
      read({ ...reactionSnapshot, organizationSlug: 'riverside' })?.href,
    ).toBe('/profile/riverside/posts/post-1');
  });

  it('links a like on a comment in an organization thread to the thread root', () => {
    expect(
      read({
        ...reactionSnapshot,
        postId: 'post-2',
        threadPostId: 'post-1',
        organizationSlug: 'riverside',
      })?.href,
    ).toBe('/profile/riverside/posts/post-1');
  });

  it('links a like on a proposal comment to the proposal', () => {
    expect(
      read({
        ...reactionSnapshot,
        decisionSlug: 'neighbourhood-fund',
        proposalProfileId: 'proposal-1',
      })?.href,
    ).toBe('/decisions/neighbourhood-fund/proposal/proposal-1');
  });

  it('links a like on a decision update to the decision updates panel', () => {
    expect(
      read({ ...reactionSnapshot, decisionSlug: 'neighbourhood-fund' })?.href,
    ).toBe('/decisions/neighbourhood-fund?panel=updates');
  });

  it('gives no link when the post has no organization or decision', () => {
    expect(read(reactionSnapshot)?.href).toBeNull();
  });
});

const revisionSnapshot = {
  proposalTitle: 'Shade trees',
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
  proposalProfileId: 'proposal-1',
  requestExcerpt: 'Please add a budget.',
};

describe('revision request notification view', () => {
  const read = (snapshot: typeof revisionSnapshot | Record<string, unknown>) =>
    getNotificationView(REVISION_REQUESTED)?.read(snapshot);

  it('keys the revision request view on the event name the pipeline records', () => {
    expect(REVISION_REQUESTED).toBe(Events.reviewRevisionRequested.name);
  });

  it('links a revision request to the proposal editor', () => {
    expect(read(revisionSnapshot)?.href).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1/edit',
    );
  });

  it('gives no link when the decision slug is missing', () => {
    expect(read({ ...revisionSnapshot, decisionSlug: null })?.href).toBeNull();
  });
});

const resubmissionSnapshot = {
  authorName: 'Ada',
  proposalTitle: 'Shade trees',
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
  assignmentId: 'assignment-1',
};

describe('resubmission notification view', () => {
  const read = (
    snapshot: typeof resubmissionSnapshot | Record<string, unknown>,
  ) => getNotificationView(REVISION_SUBMITTED)?.read(snapshot);

  it('keys the resubmission view on the event name the pipeline records', () => {
    expect(REVISION_SUBMITTED).toBe(
      Events.reviewProposalRevisionSubmitted.name,
    );
  });

  it("links a resubmission to the reviewer's assignment", () => {
    expect(read(resubmissionSnapshot)?.href).toBe(
      '/decisions/neighbourhood-fund/reviews/assignment-1',
    );
  });

  it('gives no link when the decision slug is missing', () => {
    expect(
      read({ ...resubmissionSnapshot, decisionSlug: null })?.href,
    ).toBeNull();
  });
});

const mergeSnapshot = {
  audience: 'source',
  sourceTitle: 'Shade trees',
  targetTitle: 'Riverside greening',
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
  targetProposalProfileId: 'proposal-2',
};

describe('merge notification view', () => {
  const read = (snapshot: typeof mergeSnapshot | Record<string, unknown>) =>
    getNotificationView(PROPOSAL_MERGED)?.read(snapshot);

  it('keys the merge view on the event name the pipeline records', () => {
    expect(PROPOSAL_MERGED).toBe(Events.proposalMerged.name);
  });

  it('links a merge to the proposal that survived', () => {
    expect(read(mergeSnapshot)?.href).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-2',
    );
  });

  it('rejects an audience it does not know', () => {
    expect(read({ ...mergeSnapshot, audience: 'everyone' })).toBeNull();
  });
});

const rejectionSnapshot = {
  proposalTitle: 'Shade trees',
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
  proposalProfileId: 'proposal-1',
  reason: 'ineligible',
  noteExcerpt: 'Outside the fund area.',
};

describe('rejection notification view', () => {
  const read = (snapshot: typeof rejectionSnapshot | Record<string, unknown>) =>
    getNotificationView(PROPOSAL_REJECTED)?.read(snapshot);

  it('keys the rejection view on the event name the pipeline records', () => {
    expect(PROPOSAL_REJECTED).toBe(Events.proposalRejected.name);
  });

  it('links a rejection to the proposal', () => {
    expect(read(rejectionSnapshot)?.href).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });

  it('reads a rejection without a note', () => {
    expect(read({ ...rejectionSnapshot, noteExcerpt: null })?.snapshot).toEqual(
      { ...rejectionSnapshot, noteExcerpt: null },
    );
  });

  it('rejects a reason it does not know', () => {
    expect(read({ ...rejectionSnapshot, reason: 'too-late' })).toBeNull();
  });
});

const submissionSnapshot = {
  proposalTitle: 'Shade trees',
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
  proposalProfileId: 'proposal-1',
};

describe('submission notification view', () => {
  const read = (
    snapshot: typeof submissionSnapshot | Record<string, unknown>,
  ) => getNotificationView(PROPOSAL_SUBMITTED)?.read(snapshot);

  it('keys the submission view on the event name the pipeline records', () => {
    expect(PROPOSAL_SUBMITTED).toBe(Events.proposalSubmitted.name);
  });

  it('links a submission to the proposal', () => {
    expect(read(submissionSnapshot)?.href).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });

  it('gives no link when the decision slug is missing', () => {
    expect(
      read({ ...submissionSnapshot, decisionSlug: null })?.href,
    ).toBeNull();
  });
});

const reminderSnapshot = {
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
  remainingCount: 3,
};

describe('review reminder notification view', () => {
  const read = (snapshot: typeof reminderSnapshot | Record<string, unknown>) =>
    getNotificationView(REVIEW_REMINDER)?.read(snapshot);

  it('keys the reminder view on the event name the pipeline records', () => {
    expect(REVIEW_REMINDER).toBe(Events.reviewReminderRequested.name);
  });

  it("links a reminder to the decision's current phase", () => {
    expect(read(reminderSnapshot)?.href).toBe(
      '/decisions/neighbourhood-fund/current',
    );
  });

  it('rejects a count that is not a whole number', () => {
    expect(read({ ...reminderSnapshot, remainingCount: 1.5 })).toBeNull();
  });
});

const updateSnapshot = {
  authorName: 'Ada',
  updateExcerpt: 'The ballot opens on Monday.',
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
};

describe('decision update notification view', () => {
  const read = (snapshot: typeof updateSnapshot | Record<string, unknown>) =>
    getNotificationView(DECISION_UPDATE_POSTED)?.read(snapshot);

  it('keys the update view on the event name the pipeline records', () => {
    expect(DECISION_UPDATE_POSTED).toBe(Events.decisionUpdatePosted.name);
  });

  it('links an update to the decision updates panel', () => {
    expect(read(updateSnapshot)?.href).toBe(
      '/decisions/neighbourhood-fund?panel=updates',
    );
  });

  it('rejects a snapshot with no decision slug', () => {
    expect(read({ ...updateSnapshot, decisionSlug: null })).toBeNull();
  });
});

const phaseSnapshot = {
  processName: 'Neighbourhood Fund',
  fromPhaseName: 'Submission',
  toPhaseName: 'Voting',
  decisionSlug: 'neighbourhood-fund',
};

describe('phase move notification view', () => {
  const read = (snapshot: typeof phaseSnapshot | Record<string, unknown>) =>
    getNotificationView(PHASE_TRANSITIONED)?.read(snapshot);

  it('keys the phase view on the event name the pipeline records', () => {
    expect(PHASE_TRANSITIONED).toBe(Events.phaseTransitioned.name);
  });

  it('links a phase move to the decision', () => {
    expect(read(phaseSnapshot)?.href).toBe('/decisions/neighbourhood-fund');
  });

  it('rejects a snapshot with no phase names', () => {
    expect(read({ ...phaseSnapshot, toPhaseName: undefined })).toBeNull();
  });
});

const advanceSnapshot = {
  proposalTitle: 'Shade trees',
  phaseName: 'Voting',
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
  proposalProfileId: 'proposal-1',
};

describe('proposal advance notification view', () => {
  const read = (snapshot: typeof advanceSnapshot | Record<string, unknown>) =>
    getNotificationView(PROPOSAL_ADVANCED)?.read(snapshot);

  it('links an advance to the proposal', () => {
    expect(read(advanceSnapshot)?.href).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });
});

const resultsSnapshot = {
  processName: 'Neighbourhood Fund',
  phaseName: 'Final',
  decisionSlug: 'neighbourhood-fund',
};

describe('results announcement notification view', () => {
  const read = (snapshot: typeof resultsSnapshot | Record<string, unknown>) =>
    getNotificationView(RESULTS_ANNOUNCED)?.read(snapshot);

  it('keys the results view on the event name the pipeline records', () => {
    expect(RESULTS_ANNOUNCED).toBe(Events.decisionResultsNotified.name);
  });

  it('links the results to the decision', () => {
    expect(read(resultsSnapshot)?.href).toBe('/decisions/neighbourhood-fund');
  });
});

const outcomeSnapshot = {
  proposalTitle: 'Shade trees',
  processName: 'Neighbourhood Fund',
  decisionSlug: 'neighbourhood-fund',
  proposalProfileId: 'proposal-1',
  outcome: 'selected',
  amount: 2500,
  currency: 'USD',
};

describe('proposal result notification view', () => {
  const read = (snapshot: typeof outcomeSnapshot | Record<string, unknown>) =>
    getNotificationView(PROPOSAL_RESULT_ANNOUNCED)?.read(snapshot);

  it('links a result to the proposal', () => {
    expect(read(outcomeSnapshot)?.href).toBe(
      '/decisions/neighbourhood-fund/proposal/proposal-1',
    );
  });

  it('reads a result with no amount', () => {
    expect(
      read({ ...outcomeSnapshot, outcome: 'notSelected', amount: null })
        ?.snapshot,
    ).toMatchObject({ outcome: 'notSelected', amount: null });
  });

  it('rejects an outcome it does not know', () => {
    expect(read({ ...outcomeSnapshot, outcome: 'pending' })).toBeNull();
  });
});

describe('content flagged notification view', () => {
  const read = (snapshot: Record<string, unknown>) =>
    getNotificationView(CONTENT_FLAGGED)?.read(snapshot);

  it('keys the flagged view on the event name the pipeline records', () => {
    expect(CONTENT_FLAGGED).toBe(Events.contentFlagged.name);
  });

  it('links a flagged proposal to the proposal', () => {
    expect(
      read({
        contentType: 'proposal',
        label: 'Shade trees',
        decisionSlug: 'neighbourhood-fund',
        proposalProfileId: 'proposal-1',
      })?.href,
    ).toBe('/decisions/neighbourhood-fund/proposal/proposal-1');
  });

  it('reads a flagged account with no label and no link', () => {
    expect(
      read({
        contentType: 'account',
        label: null,
        decisionSlug: null,
        proposalProfileId: null,
      }),
    ).toEqual({
      snapshot: {
        contentType: 'account',
        label: null,
        decisionSlug: null,
        proposalProfileId: null,
      },
      href: null,
    });
  });

  it('rejects a content type it does not know', () => {
    expect(
      read({
        contentType: 'video',
        label: null,
        decisionSlug: null,
        proposalProfileId: null,
      }),
    ).toBeNull();
  });
});

describe('profile invite notification view', () => {
  const read = (snapshot: Record<string, unknown>) =>
    getNotificationView(PROFILE_INVITED)?.read(snapshot);
  const inviteSnapshot = {
    inviteId: '5f1c3a52-6d0e-4b7a-9c1f-2a8e4d6b7c90',
    inviterName: 'Ada',
    profileName: 'Neighbourhood Fund',
  };

  it('reads an invite with no link, so the row can hold its buttons', () => {
    expect(read(inviteSnapshot)).toEqual({
      snapshot: inviteSnapshot,
      href: null,
    });
  });

  it('rejects an invite with no invite id to answer', () => {
    expect(read({ ...inviteSnapshot, inviteId: undefined })).toBeNull();
  });
});

describe('proposal followed notification view', () => {
  const read = (snapshot: Record<string, unknown>) =>
    getNotificationView(PROPOSAL_FOLLOWED)?.read(snapshot);
  const followSnapshot = {
    followerName: 'Ada',
    proposalTitle: 'Shade trees',
    decisionSlug: 'neighbourhood-fund',
    proposalProfileId: 'proposal-1',
  };

  it('keys the follow view on the event name the pipeline records', () => {
    expect(PROPOSAL_FOLLOWED).toBe(Events.proposalFollowed.name);
  });

  it('links a follow to the followed proposal', () => {
    expect(read(followSnapshot)).toEqual({
      snapshot: followSnapshot,
      href: '/decisions/neighbourhood-fund/proposal/proposal-1',
    });
  });

  it('rejects a follow with no proposal title', () => {
    expect(read({ ...followSnapshot, proposalTitle: undefined })).toBeNull();
  });
});

describe('profile followed notification view', () => {
  const read = (snapshot: Record<string, unknown>) =>
    getNotificationView(PROFILE_FOLLOWED)?.read(snapshot);
  const followSnapshot = {
    followerName: 'Ada',
    followerSlug: 'ada',
    followedOrgName: null,
  };

  it('keys the follow view on the event name the pipeline records', () => {
    expect(PROFILE_FOLLOWED).toBe(Events.profileFollowed.name);
  });

  it('links a follow of a person to the follower', () => {
    expect(read(followSnapshot)).toEqual({
      snapshot: followSnapshot,
      href: '/profile/ada',
    });
  });

  it('reads a follow of an org with the org name', () => {
    const orgSnapshot = { ...followSnapshot, followedOrgName: 'Tree Trust' };

    expect(read(orgSnapshot)).toEqual({
      snapshot: orgSnapshot,
      href: '/profile/ada',
    });
  });

  it('rejects a follow with no follower slug', () => {
    expect(read({ ...followSnapshot, followerSlug: undefined })).toBeNull();
  });
});

describe('decision joined notification view', () => {
  const read = (snapshot: Record<string, unknown>) =>
    getNotificationView(DECISION_JOINED)?.read(snapshot);
  const joinSnapshot = {
    joinerName: 'Ada',
    processName: 'Neighbourhood fund',
    decisionSlug: 'neighbourhood-fund',
  };

  it('keys the join view on the event name the pipeline records', () => {
    expect(DECISION_JOINED).toBe(Events.decisionJoined.name);
  });

  it('links a join to the decision', () => {
    expect(read(joinSnapshot)).toEqual({
      snapshot: joinSnapshot,
      href: '/decisions/neighbourhood-fund',
    });
  });

  it('rejects a join with no decision slug', () => {
    expect(read({ ...joinSnapshot, decisionSlug: undefined })).toBeNull();
  });
});

describe('namesActor', () => {
  it.each([
    PROPOSAL_COMMENT_POSTED,
    COMMENT_POSTED,
    REACTION_ADDED,
    REVISION_SUBMITTED,
    DECISION_UPDATE_POSTED,
    PROPOSAL_FOLLOWED,
    PROFILE_FOLLOWED,
    DECISION_JOINED,
    PROFILE_INVITED,
  ])('is true for %s, whose row names the person who acted', (verb) => {
    expect(getNotificationView(verb)?.namesActor).toBe(true);
  });

  it.each([
    REVISION_REQUESTED,
    PROPOSAL_MERGED,
    PROPOSAL_REJECTED,
    PROPOSAL_SUBMITTED,
    REVIEW_REMINDER,
    PHASE_TRANSITIONED,
    PROPOSAL_ADVANCED,
    RESULTS_ANNOUNCED,
    PROPOSAL_RESULT_ANNOUNCED,
    CONTENT_FLAGGED,
  ])('is false for %s, whose row does not name the actor', (verb) => {
    expect(getNotificationView(verb)?.namesActor).toBe(false);
  });
});
