'use client';

import type { NotificationEncoded } from '@op/api/encoders';

import { useTranslations } from '@/lib/i18n';

export const NotificationRowContent = ({
  notification,
}: {
  notification: NotificationEncoded;
}) => {
  const { verb } = notification;
  switch (verb) {
    case 'proposalComment/posted':
      return <ProposalCommentRow snapshot={notification.snapshot} />;
    case 'comment/posted':
      return <PostCommentRow snapshot={notification.snapshot} />;
    case 'post/reaction-added':
      return <PostReactionRow snapshot={notification.snapshot} />;
    default:
      verb satisfies never;
      return null;
  }
};

const ProposalCommentRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'proposalComment/posted' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <>
      <span className="text-label">
        {t.rich('proposalCommentSummary', {
          commenterName: snapshot.commenterName,
          proposalTitle: snapshot.proposalTitle,
          name: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
          title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        })}
      </span>
      <Excerpt text={snapshot.commentExcerpt} />
    </>
  );
};

const PostCommentRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'comment/posted' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <>
      <span className="text-label">
        {t.rich('postCommentSummary', {
          commenterName: snapshot.commenterName,
          name: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        })}
      </span>
      <Excerpt text={snapshot.commentExcerpt} />
    </>
  );
};

const PostReactionRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'post/reaction-added' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');
  const message =
    snapshot.reactionType === 'like'
      ? 'postLikedSummary'
      : 'postReactedSummary';

  return (
    <>
      <span className="text-label">
        {t.rich(message, {
          reactorName: snapshot.reactorName,
          name: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        })}
      </span>
      <Excerpt text={snapshot.postExcerpt} />
    </>
  );
};

const Excerpt = ({ text }: { text: string }) => (
  <span
    dir="auto"
    className="line-clamp-2 text-label text-muted-foreground ltr:text-left rtl:text-right"
  >
    {text}
  </span>
);
