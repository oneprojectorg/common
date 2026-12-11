import { Events } from '@op/events';
import { describe, expect, it } from 'vitest';

import {
  getNotificationView,
  getProposalPath,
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
