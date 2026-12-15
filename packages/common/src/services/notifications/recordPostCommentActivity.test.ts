import { describe, expect, it } from 'vitest';

import { postCommentPostedVerb } from './recordPostCommentActivity';

describe('postCommentPostedVerb context', () => {
  it('reads a context saved before it carried the proposal', () => {
    const savedContext = {
      commenter: { id: 'profile-2', type: 'individual', name: 'Ada' },
      commentContent: 'Count me in',
      parentContent: 'We are planting trees on Saturday',
      parentAuthor: { id: 'profile-1', type: 'individual' },
      parentOrganization: null,
      decisionSlug: 'neighbourhood-fund',
      threadPostId: 'post-0',
    };

    expect(
      postCommentPostedVerb.contextSchema.parse(savedContext),
    ).toMatchObject({ proposalProfileId: null });
  });
});
