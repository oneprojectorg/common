'use client';

import type { NotificationEncoded } from '@op/api/encoders';

import { useTranslations } from '@/lib/i18n';

import { useAuthorName } from '../decisions/useAuthorName';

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
  const formatAuthorName = useAuthorName();

  return (
    <>
      <span className="text-label">
        {t.rich('proposalCommentSummary', {
          commenterName:
            formatAuthorName({
              name: snapshot.commenterName,
              participantNumber: snapshot.participantNumber,
            }) ?? '',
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
  const formatAuthorName = useAuthorName();

  return (
    <>
      <span className="text-label">
        {t.rich('postCommentSummary', {
          commenterName:
            formatAuthorName({
              name: snapshot.commenterName,
              participantNumber: snapshot.participantNumber,
            }) ?? '',
          name: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        })}
      </span>
      <Excerpt text={snapshot.commentExcerpt} />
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
