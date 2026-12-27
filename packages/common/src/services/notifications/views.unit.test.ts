import { Events } from '@op/events';
import { describe, expect, it } from 'vitest';

import {
  COMMENT_POSTED,
  getNotificationView,
  getPostPath,
  getProposalPath,
  PROJECT_STEWARD_ACCEPTED,
  PROJECT_STEWARD_ASKED,
  PROJECT_STEWARD_DECLINED,
  PROJECT_ARCHIVED,
  PROJECT_UPDATE_POSTED,
  PROPOSAL_COMMENT_POSTED,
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

  it('links a reply in a proposal comment thread to the proposal', () => {
    const snapshot = {
      ...replySnapshot,
      decisionSlug: 'neighbourhood-fund',
      proposalProfileId: 'profile-1',
    };

    expect(getNotificationView(COMMENT_POSTED)?.read(snapshot)?.href).toBe(
      '/decisions/neighbourhood-fund/proposal/profile-1',
    );
  });

  it('links a reply on a project update to the thread of that update on the project page', () => {
    const snapshot = {
      ...replySnapshot,
      projectName: 'Shade trees',
      projectSlug: 'shade-trees',
    };

    expect(getNotificationView(COMMENT_POSTED)?.read(snapshot)).toEqual({
      snapshot,
      href: '/projects/shade-trees?update=post-0',
    });
  });

  it('reads a reply snapshot recorded before it carried the proposal', () => {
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

describe('project update notification view', () => {
  const projectUpdateSnapshot = {
    authorName: 'Ada',
    projectName: 'Shade trees',
    projectSlug: 'shade-trees',
    updateExcerpt: 'We planted the first ten trees',
  };

  it('keys the project update view on the event name the pipeline records', () => {
    expect(PROJECT_UPDATE_POSTED).toBe(Events.projectUpdatePosted.name);
  });

  it('reads a project update snapshot and links to the project page', () => {
    expect(
      getNotificationView(PROJECT_UPDATE_POSTED)?.read(projectUpdateSnapshot),
    ).toEqual({
      snapshot: projectUpdateSnapshot,
      href: '/projects/shade-trees',
    });
  });

  it('rejects a project update snapshot without the project slug', () => {
    const { projectSlug: _projectSlug, ...withoutSlug } = projectUpdateSnapshot;

    expect(
      getNotificationView(PROJECT_UPDATE_POSTED)?.read(withoutSlug),
    ).toBeNull();
  });

  it('keys the steward ask view on the event name the pipeline records', () => {
    expect(PROJECT_STEWARD_ASKED).toBe(Events.projectStewardAsked.name);
  });

  it('reads a steward ask snapshot and links to the project page', () => {
    const stewardAskedSnapshot = {
      askerName: 'Ada',
      organizationName: 'Tool Library',
      projectName: 'Shade trees',
      projectSlug: 'shade-trees',
    };

    expect(
      getNotificationView(PROJECT_STEWARD_ASKED)?.read(stewardAskedSnapshot),
    ).toEqual({
      snapshot: stewardAskedSnapshot,
      href: '/projects/shade-trees',
    });
  });

  it('keys the steward answer views on the event names the pipeline records', () => {
    expect(PROJECT_STEWARD_ACCEPTED).toBe(Events.projectStewardAccepted.name);
    expect(PROJECT_STEWARD_DECLINED).toBe(Events.projectStewardDeclined.name);
  });

  it.each([PROJECT_STEWARD_ACCEPTED, PROJECT_STEWARD_DECLINED])(
    'reads a %s snapshot and links to the project page',
    (verb) => {
      const answerSnapshot = {
        organizationName: 'Tool Library',
        projectName: 'Shade trees',
        projectSlug: 'shade-trees',
      };

      expect(getNotificationView(verb)?.read(answerSnapshot)).toEqual({
        snapshot: answerSnapshot,
        href: '/projects/shade-trees',
      });
    },
  );

  it('reads a project/archived snapshot and links to the project page', () => {
    const archivedSnapshot = {
      projectName: 'Shade trees',
      projectSlug: 'shade-trees',
      noteExcerpt: 'The site closed.',
    };

    expect(PROJECT_ARCHIVED).toBe(Events.projectArchived.name);
    expect(
      getNotificationView(PROJECT_ARCHIVED)?.read(archivedSnapshot),
    ).toEqual({ snapshot: archivedSnapshot, href: '/projects/shade-trees' });
  });
});
