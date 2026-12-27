'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useUser } from '@/utils/UserProvider';
import { createCommentsQueryKey } from '@/utils/queryKeys';
import { userCanInteract } from '@/utils/userCanInteract';
import { trpc } from '@op/api/client';
import type { Post } from '@op/api/encoders';
import { PROJECT_UPDATE_THREAD_PARAM } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Input } from '@op/sense/Input';
import { Skeleton } from '@op/sense/Skeleton';
import { toast } from '@op/sense/Toast';
import { QueryErrorResetBoundary } from '@tanstack/react-query';
import { useQueryState } from 'nuqs';
import { Suspense, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, RefObject } from 'react';
import { LuMessageCircle, LuReply } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { OrganizationAvatar } from '@/components/OrganizationAvatar';
import { PostMenu } from '@/components/PostFeed';

import {
  type ProjectSteward,
  ProjectStewardAvatar,
} from '../ProjectStewardLink';
import { ProjectUpdateTime } from './ProjectUpdateTime';

/**
 * The foot of a project update: a toggle that opens the replies in place and a
 * Reply button that opens them with the reply field focused. A steward
 * replies as its organization, everyone else as themselves.
 */
export const ProjectUpdateReplies = ({
  post,
  canModerate,
  replyAuthor,
}: {
  post: Post;
  /** Whether the viewer may delete any reply. */
  canModerate: boolean;
  /** The steward organization the viewer replies as. Omit to reply as themselves. */
  replyAuthor?: ProjectSteward;
}) => {
  const t = useTranslations('projects.updates');
  const { user } = useUser();
  const [linkedUpdateId] = useQueryState(PROJECT_UPDATE_THREAD_PARAM);
  const isLinkedThread = linkedUpdateId === post.id;
  const [isOpen, setIsOpen] = useState(isLinkedThread);
  const [focusRequest, setFocusRequest] = useState(0);
  const replyFieldRef = useRef<HTMLInputElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const threadId = useId();
  const canReply = userCanInteract(user);
  const replyCount = post.commentCount ?? 0;

  useEffect(() => {
    if (focusRequest > 0) {
      replyFieldRef.current?.focus();
    }
  }, [focusRequest]);

  useEffect(() => {
    if (isLinkedThread) {
      threadRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [isLinkedThread]);

  return (
    <>
      <div className="-ms-3 flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={isOpen}
          aria-controls={isOpen ? threadId : undefined}
          aria-label={t('repliesToggleLabel', { count: replyCount })}
          className="text-muted-foreground hover:text-foreground aria-expanded:text-foreground"
          onClick={() => setIsOpen((current) => !current)}
        >
          <LuMessageCircle aria-hidden />
          <span>{replyCount}</span>
        </Button>
        {canReply ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => {
              setIsOpen(true);
              setFocusRequest((current) => current + 1);
            }}
          >
            <LuReply aria-hidden />
            {t('replyAction')}
          </Button>
        ) : null}
      </div>

      {isOpen ? (
        <div ref={threadRef} id={threadId} className="flex flex-col gap-4">
          <div aria-live="polite" className="flex flex-col gap-4">
            <QueryErrorResetBoundary>
              {({ reset }) => (
                <APIErrorBoundary
                  fallbacks={{
                    default: ({ resetErrorBoundary }) => (
                      <RepliesLoadError
                        onRetry={() => {
                          reset();
                          resetErrorBoundary();
                        }}
                      />
                    ),
                  }}
                >
                  <Suspense fallback={<RepliesSkeleton />}>
                    <ReplyListSuspense
                      postId={post.id}
                      canModerate={canModerate}
                    />
                  </Suspense>
                </APIErrorBoundary>
              )}
            </QueryErrorResetBoundary>
          </div>
          {canReply ? (
            <ReplyForm
              postId={post.id}
              fieldRef={replyFieldRef}
              author={replyAuthor}
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
};

const ReplyListSuspense = ({
  postId,
  canModerate,
}: {
  postId: string;
  canModerate: boolean;
}) => {
  const [replies] = trpc.posts.getPosts.useSuspenseQuery(
    createCommentsQueryKey(postId),
  );
  const { user } = useUser();

  return replies.items.map((reply) => (
    <div key={reply.id} className="flex gap-3">
      <OrganizationAvatar
        profile={reply.profile ?? undefined}
        className="size-8 shrink-0"
      />
      <div className="min-w-0 flex-1">
        <p className="text-base">
          <bdi className="font-strong">{reply.profile?.name}</bdi>
          {reply.createdAt ? (
            <ProjectUpdateTime
              date={reply.createdAt}
              className="ms-1 text-sm text-muted-foreground"
            />
          ) : null}
        </p>
        <p dir="auto" className="mt-1 text-base whitespace-pre-wrap">
          {reply.content}
        </p>
      </div>
      <PostMenu post={reply} user={user} canModerate={canModerate} />
    </div>
  ));
};

const ReplyForm = ({
  postId,
  fieldRef,
  author,
}: {
  postId: string;
  fieldRef: RefObject<HTMLInputElement | null>;
  author?: ProjectSteward;
}) => {
  const t = useTranslations('projects.updates');
  const { user } = useUser();
  const utils = trpc.useUtils();
  const [content, setContent] = useState('');

  const createReply = trpc.posts.createPost.useMutation({
    onSuccess: () => {
      setContent('');
      void utils.posts.getPosts.invalidate(createCommentsQueryKey(postId));
      void utils.posts.listProfilePosts.invalidate();
    },
    onError: () => {
      toast.error(t('replyError'));
    },
  });

  const handleReplySubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      fieldRef.current?.focus();
      return;
    }
    createReply.mutate({
      content: trimmedContent,
      parentPostId: postId,
      authorProfileId: author?.id,
    });
  };

  return (
    <form onSubmit={handleReplySubmit} className="flex items-center gap-3">
      {author ? (
        <span
          title={t('composerAvatarTitle', { name: author.name })}
          className="shrink-0"
        >
          <ProjectStewardAvatar steward={author} size="default" />
        </span>
      ) : user?.currentProfile ? (
        <OrganizationAvatar
          profile={user.currentProfile}
          withLink={false}
          className="size-8 shrink-0"
        />
      ) : (
        <div className="size-8 shrink-0 rounded-full bg-secondary" />
      )}
      <Input
        ref={fieldRef}
        aria-label={t('replyLabel')}
        placeholder={t('replyPlaceholder')}
        value={content}
        onChange={(event) => setContent(event.target.value)}
        className="min-w-0 flex-1"
      />
      <Button type="submit" loading={createReply.isPending}>
        {t('replySubmitAction')}
      </Button>
    </form>
  );
};

const RepliesLoadError = ({ onRetry }: { onRetry: () => void }) => {
  const t = useTranslations('projects.updates');
  const tRoot = useTranslations();

  return (
    <div className="flex items-center justify-between gap-2">
      <p role="alert" className="text-sm text-muted-foreground">
        {t('repliesLoadError')}
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {tRoot('Try again')}
      </Button>
    </div>
  );
};

const RepliesSkeleton = () => (
  <div className="flex gap-3">
    <Skeleton className="size-8 shrink-0 rounded-full" />
    <div className="flex flex-1 flex-col gap-2">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-4 w-full" />
    </div>
  </div>
);
