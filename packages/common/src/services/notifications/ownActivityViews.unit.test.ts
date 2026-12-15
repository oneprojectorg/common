import { describe, expect, it } from 'vitest';

import { readOwnActivity } from './ownActivityViews';
import {
  DECISION_JOINED,
  PROFILE_FOLLOWED,
  PROPOSAL_COMMENT_POSTED,
  PROPOSAL_FOLLOWED,
  PROPOSAL_SUBMITTED,
  REACTION_ADDED,
} from './views';

describe('readOwnActivity', () => {
  it('reads a proposal follow as the proposal and its page', () => {
    expect(
      readOwnActivity({
        verb: PROPOSAL_FOLLOWED,
        snapshot: {
          followerName: 'Ada',
          proposalTitle: 'Shade trees',
          decisionSlug: 'neighbourhood-fund',
          proposalProfileId: 'profile-1',
        },
        targetProfile: null,
      }),
    ).toEqual({
      verb: PROPOSAL_FOLLOWED,
      title: 'Shade trees',
      context: null,
      href: '/decisions/neighbourhood-fund/proposal/profile-1',
    });
  });

  it.for([
    { type: 'org', href: '/org/river-trust' },
    { type: 'individual', href: '/profile/river-trust' },
  ])(
    'reads a follow of an $type profile as that profile, named as it is now',
    ({ type, href }) => {
      expect(
        readOwnActivity({
          verb: PROFILE_FOLLOWED,
          snapshot: {
            followerName: 'Ada',
            followerSlug: 'ada',
            followedOrgName: 'Old name',
          },
          targetProfile: { name: 'River Trust', slug: 'river-trust', type },
        }),
      ).toEqual({
        verb: PROFILE_FOLLOWED,
        title: 'River Trust',
        context: null,
        href,
      });
    },
  );

  it('drops a profile follow whose profile is gone', () => {
    expect(
      readOwnActivity({
        verb: PROFILE_FOLLOWED,
        snapshot: {
          followerName: 'Ada',
          followerSlug: 'ada',
          followedOrgName: null,
        },
        targetProfile: null,
      }),
    ).toBeNull();
  });

  it('reads a reaction as the post excerpt and the post link', () => {
    expect(
      readOwnActivity({
        verb: REACTION_ADDED,
        snapshot: {
          reactorName: 'Ada',
          reactionType: 'like',
          postExcerpt: 'We planted forty trees',
          postId: 'post-2',
          organizationSlug: 'river-trust',
          decisionSlug: null,
          proposalProfileId: null,
          threadPostId: 'post-1',
        },
        targetProfile: null,
      }),
    ).toEqual({
      verb: REACTION_ADDED,
      title: 'We planted forty trees',
      context: null,
      href: '/profile/river-trust/posts/post-1',
    });
  });

  it('reads a submission as the proposal in its process', () => {
    expect(
      readOwnActivity({
        verb: PROPOSAL_SUBMITTED,
        snapshot: {
          proposalTitle: 'Shade trees',
          processName: 'Neighbourhood Fund',
          decisionSlug: 'neighbourhood-fund',
          proposalProfileId: 'profile-1',
        },
        targetProfile: null,
      }),
    ).toEqual({
      verb: PROPOSAL_SUBMITTED,
      title: 'Shade trees',
      context: 'Neighbourhood Fund',
      href: '/decisions/neighbourhood-fund/proposal/profile-1',
    });
  });

  it('reads a join as the process and its page', () => {
    expect(
      readOwnActivity({
        verb: DECISION_JOINED,
        snapshot: {
          joinerName: 'Ada',
          processName: 'Neighbourhood Fund',
          decisionSlug: 'neighbourhood-fund',
        },
        targetProfile: null,
      }),
    ).toEqual({
      verb: DECISION_JOINED,
      title: 'Neighbourhood Fund',
      context: null,
      href: '/decisions/neighbourhood-fund',
    });
  });

  it('drops a verb that is not a receipt of your own action', () => {
    expect(
      readOwnActivity({
        verb: PROPOSAL_COMMENT_POSTED,
        snapshot: {},
        targetProfile: null,
      }),
    ).toBeNull();
  });

  it('drops a snapshot that does not match its verb', () => {
    expect(
      readOwnActivity({
        verb: PROPOSAL_SUBMITTED,
        snapshot: { proposalTitle: 'Shade trees' },
        targetProfile: null,
      }),
    ).toBeNull();
  });
});
