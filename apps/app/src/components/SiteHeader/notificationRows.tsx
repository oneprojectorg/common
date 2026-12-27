'use client';

import type { NotificationEncoded } from '@op/api/encoders';

import { useTranslations } from '@/lib/i18n';

import { useProjectDates } from '@/components/projects/projectDates';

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
    case 'projectUpdate/posted':
      return <ProjectUpdateRow snapshot={notification.snapshot} />;
    case 'projectSteward/asked':
      return <ProjectStewardAskedRow snapshot={notification.snapshot} />;
    case 'projectSteward/accepted':
      return (
        <ProjectStewardAnswerRow
          summaryKey="projectStewardAcceptedSummary"
          snapshot={notification.snapshot}
        />
      );
    case 'projectSteward/declined':
      return (
        <ProjectStewardAnswerRow
          summaryKey="projectStewardDeclinedSummary"
          snapshot={notification.snapshot}
        />
      );
    case 'project/archived':
      return <ProjectArchivedRow snapshot={notification.snapshot} />;
    case 'update_due':
      return <ProjectUpdateDueRow snapshot={notification.snapshot} />;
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

  if (snapshot.projectName) {
    return (
      <>
        <span className="text-label">
          {t.rich('projectReplySummary', {
            projectName: snapshot.projectName,
            title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
          })}
        </span>
        <span
          dir="auto"
          className="line-clamp-2 text-label text-muted-foreground ltr:text-left rtl:text-right"
        >
          {t.rich('projectReplyExcerpt', {
            commenterName: snapshot.commenterName,
            excerpt: snapshot.commentExcerpt,
            name: (chunks) => <bdi>{chunks}</bdi>,
          })}
        </span>
      </>
    );
  }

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

const ProjectUpdateRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'projectUpdate/posted' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <>
      <span className="text-label">
        {t.rich('projectUpdateSummary', {
          authorName: snapshot.authorName,
          projectName: snapshot.projectName,
          name: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
          title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        })}
      </span>
      <Excerpt text={snapshot.updateExcerpt} />
    </>
  );
};

const ProjectStewardAskedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'projectSteward/asked' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <span className="text-label">
      {t.rich('projectStewardAskedSummary', {
        askerName: snapshot.askerName,
        organizationName: snapshot.organizationName,
        projectName: snapshot.projectName,
        name: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
      })}
    </span>
  );
};

const ProjectStewardAnswerRow = ({
  summaryKey,
  snapshot,
}: {
  summaryKey: 'projectStewardAcceptedSummary' | 'projectStewardDeclinedSummary';
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'projectSteward/accepted' | 'projectSteward/declined' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <span className="text-label">
      {t.rich(summaryKey, {
        organizationName: snapshot.organizationName,
        projectName: snapshot.projectName,
        name: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
      })}
    </span>
  );
};

const ProjectArchivedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'project/archived' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <>
      <span className="text-label">
        {t.rich('projectArchivedSummary', {
          projectName: snapshot.projectName,
          title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        })}
      </span>
      <Excerpt text={snapshot.noteExcerpt} />
    </>
  );
};

const ProjectUpdateDueRow = ({
  snapshot,
}: {
  snapshot: Extract<NotificationEncoded, { verb: 'update_due' }>['snapshot'];
}) => {
  const t = useTranslations('notifications');
  const { formatDate, formatDay } = useProjectDates();

  return (
    <>
      <span className="text-label">
        {t.rich('projectUpdateDueSummary', {
          date: formatDay(snapshot.dueOn),
          projectName: snapshot.projectName,
          title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        })}
      </span>
      <span className="text-label text-muted-foreground">
        {snapshot.lastUpdatedAt
          ? t('projectUpdateDueLastHeard', {
              date: formatDate(snapshot.lastUpdatedAt),
            })
          : t('projectUpdateDueNothingPosted')}
      </span>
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
