import type { CommonUser, Post } from '@op/api/encoders';
import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PostItem } from '@/components/PostFeed';

import type { ProjectSteward } from '../ProjectStewardLink';
import { ProjectUpdateReplies } from './ProjectUpdateReplies';
import { ProjectUpdateTime } from './ProjectUpdateTime';

/** One update in the project timeline, with its replies in place. */
export const ProjectUpdatePost = ({
  post,
  user,
  onLikeClick,
  statusChange,
  phase,
  isOnHold = false,
  canModerate,
  replyAuthor,
}: {
  post: Post;
  user?: CommonUser;
  onLikeClick: (postId: string) => Promise<unknown>;
  /** What the update did to the status, for example " moved this to Done". Omit for none. */
  statusChange?: ReactNode;
  /** The phase the project was in when the update did not change it. Omit for none. */
  phase?: string;
  /** Whether the project was on hold when the update was posted. */
  isOnHold?: boolean;
  /** Whether the viewer may delete any update or reply. */
  canModerate: boolean;
  /** The steward organization the viewer replies as. Omit to reply as themselves. */
  replyAuthor?: ProjectSteward;
}) => {
  const t = useTranslations('projects.updates');

  return (
    <PostItem
      post={post}
      organization={null}
      user={user}
      withLinks
      stacked
      onLikeClick={onLikeClick}
      className="pt-4 pb-5 sm:px-0"
      mainClassName="gap-3"
      avatarClassName="size-10"
      nameClassName="font-strong text-foreground"
      nameLinkClassName="hover:underline"
      nameSuffix={statusChange}
      timestamp={
        post.createdAt ? <ProjectUpdateTime date={post.createdAt} /> : undefined
      }
      timestampSuffix={
        phase ? (
          <>
            {' · '}
            <bdi>{phase}</bdi>
            {isOnHold ? t('onHoldSuffix') : null}
          </>
        ) : undefined
      }
      linkPreviewVariant="card"
      canModerate={canModerate}
      actions={
        <ProjectUpdateReplies
          post={post}
          canModerate={canModerate}
          replyAuthor={replyAuthor}
        />
      }
    />
  );
};
