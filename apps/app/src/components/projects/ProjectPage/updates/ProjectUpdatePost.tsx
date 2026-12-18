import type { CommonUser, Organization, Post } from '@op/api/encoders';
import type { ReactNode } from 'react';

import { PostItem } from '@/components/PostFeed';

/** One update in the project timeline. */
export const ProjectUpdatePost = ({
  post,
  user,
  onLikeClick,
  onCommentClick,
  statusChange,
  phase,
}: {
  post: Post;
  user?: CommonUser;
  onLikeClick: (postId: string) => Promise<unknown>;
  onCommentClick: (post: Post, organization: Organization | null) => void;
  /** What the update did to the status, for example " moved this to Done". Omit for none. */
  statusChange?: ReactNode;
  /** The phase the project was in when the update did not change it. Omit for none. */
  phase?: string;
}) => (
  <PostItem
    post={post}
    organization={null}
    user={user}
    withLinks
    onLikeClick={onLikeClick}
    onCommentClick={onCommentClick}
    className="py-5 sm:px-0"
    avatarClassName="size-10"
    nameSuffix={statusChange}
    timestampSuffix={
      phase ? (
        <>
          {' · '}
          <bdi>{phase}</bdi>
        </>
      ) : undefined
    }
  />
);
