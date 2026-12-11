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
      <span
        dir="auto"
        className="line-clamp-2 text-label text-muted-foreground ltr:text-left rtl:text-right"
      >
        {snapshot.commentExcerpt}
      </span>
    </>
  );
};
