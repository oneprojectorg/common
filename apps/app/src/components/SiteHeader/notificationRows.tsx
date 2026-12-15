'use client';

import { trpc } from '@op/api/client';
import type { NotificationEncoded } from '@op/api/encoders';
import { RejectionReason } from '@op/common/client';
import { Button, buttonVariants } from '@op/sense/Button';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { useFormatter } from 'next-intl';
import { type ReactNode, useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

const CONFIRMATION_MS = 2500;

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
    case 'review/revision-requested':
      return (
        <RevisionRequestRow
          snapshot={notification.snapshot}
          resolved={notification.resolvedAt !== null}
        />
      );
    case 'review/proposal-revision-submitted':
      return (
        <RevisionSubmittedRow
          snapshot={notification.snapshot}
          resolved={notification.resolvedAt !== null}
        />
      );
    case 'proposal/merged':
      return <ProposalMergedRow snapshot={notification.snapshot} />;
    case 'proposal/rejected':
      return <ProposalRejectedRow snapshot={notification.snapshot} />;
    case 'proposal/submitted':
      return <ProposalSubmittedRow snapshot={notification.snapshot} />;
    case 'decision/update-posted':
      return <DecisionUpdatePostedRow snapshot={notification.snapshot} />;
    case 'decision/phase-transitioned':
      return <PhaseTransitionedRow snapshot={notification.snapshot} />;
    case 'proposal/advanced':
      return <ProposalAdvancedRow snapshot={notification.snapshot} />;
    case 'decision/results-notified':
      return <ResultsAnnouncedRow snapshot={notification.snapshot} />;
    case 'proposal/result-announced':
      return <ProposalResultRow snapshot={notification.snapshot} />;
    case 'content/flagged':
      return <ContentFlaggedRow snapshot={notification.snapshot} />;
    case 'proposal/followed':
      return <ProposalFollowedRow snapshot={notification.snapshot} />;
    case 'profile/followed':
      return <ProfileFollowedRow snapshot={notification.snapshot} />;
    case 'decision/joined':
      return <DecisionJoinedRow snapshot={notification.snapshot} />;
    case 'profile/invited':
      return (
        <ProfileInviteRow
          snapshot={notification.snapshot}
          resolved={notification.resolvedAt !== null}
        />
      );
    case 'review/reminder-requested':
      return (
        <ReviewReminderRow
          snapshot={notification.snapshot}
          resolved={notification.resolvedAt !== null}
        />
      );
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

const RevisionRequestRow = ({
  snapshot,
  resolved,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'review/revision-requested' }
  >['snapshot'];
  resolved: boolean;
}) => {
  const t = useTranslations('notifications');
  const title = (chunks: ReactNode) => (
    <bdi className="font-medium">{chunks}</bdi>
  );

  if (resolved) {
    return (
      <span className="text-label">
        {t.rich('revisionResubmittedSummary', {
          proposalTitle: snapshot.proposalTitle,
          title,
        })}
      </span>
    );
  }

  return (
    <>
      <span className="text-label">
        {t.rich('revisionRequestedSummary', {
          proposalTitle: snapshot.proposalTitle,
          title,
        })}
      </span>
      <Excerpt text={snapshot.requestExcerpt} />
      <span
        className={cn(
          buttonVariants({ variant: 'outline', size: 'sm' }),
          'self-start',
        )}
      >
        {t('reviseProposalAction')}
      </span>
    </>
  );
};

const RevisionSubmittedRow = ({
  snapshot,
  resolved,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'review/proposal-revision-submitted' }
  >['snapshot'];
  resolved: boolean;
}) => {
  const t = useTranslations('notifications');
  const title = (chunks: ReactNode) => (
    <bdi className="font-medium">{chunks}</bdi>
  );

  if (resolved) {
    return (
      <span className="text-label">
        {t.rich('proposalReviewedSummary', {
          proposalTitle: snapshot.proposalTitle,
          title,
        })}
      </span>
    );
  }

  return (
    <>
      <span className="text-label">
        {t.rich('revisionSubmittedSummary', {
          authorName: snapshot.authorName,
          proposalTitle: snapshot.proposalTitle,
          name: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
          title,
        })}
      </span>
      <span
        className={cn(
          buttonVariants({ variant: 'outline', size: 'sm' }),
          'self-start',
        )}
      >
        {t('reviewAgainAction')}
      </span>
    </>
  );
};

const ProposalMergedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'proposal/merged' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');
  const message =
    snapshot.audience === 'source'
      ? 'proposalMergedSummary'
      : 'proposalMergedIntoYoursSummary';

  return (
    <span className="text-label">
      {t.rich(message, {
        sourceTitle: snapshot.sourceTitle,
        targetTitle: snapshot.targetTitle,
        source: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        target: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
      })}
    </span>
  );
};

const REJECTION_REASON_KEYS = {
  [RejectionReason.INELIGIBLE]: 'rejectionIneligibleReason',
  [RejectionReason.DUPLICATE]: 'rejectionDuplicateReason',
  [RejectionReason.OFF_TOPIC]: 'rejectionOffTopicReason',
  [RejectionReason.INFEASIBLE]: 'rejectionInfeasibleReason',
} as const satisfies Record<RejectionReason, string>;

const ProposalRejectedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'proposal/rejected' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <>
      <span className="text-label">
        {t.rich('proposalRejectedSummary', {
          proposalTitle: snapshot.proposalTitle,
          title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        })}
      </span>
      <span className="text-label text-muted-foreground">
        {t(REJECTION_REASON_KEYS[snapshot.reason])}
      </span>
      {snapshot.noteExcerpt ? <Excerpt text={snapshot.noteExcerpt} /> : null}
    </>
  );
};

const ProposalSubmittedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'proposal/submitted' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <span className="text-label">
      {t.rich('proposalSubmittedSummary', {
        proposalTitle: snapshot.proposalTitle,
        processName: snapshot.processName,
        title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        process: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
      })}
    </span>
  );
};

const ReviewReminderRow = ({
  snapshot,
  resolved,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'review/reminder-requested' }
  >['snapshot'];
  resolved: boolean;
}) => {
  const t = useTranslations('notifications');
  const process = (chunks: ReactNode) => (
    <bdi className="font-medium">{chunks}</bdi>
  );

  if (resolved) {
    return (
      <span className="text-label">
        {t.rich('reviewsFinishedSummary', {
          processName: snapshot.processName,
          process,
        })}
      </span>
    );
  }

  return (
    <>
      <span className="text-label">
        {t.rich('reviewsLeftSummary', {
          remainingCount: snapshot.remainingCount,
          processName: snapshot.processName,
          process,
        })}
      </span>
      <span
        className={cn(
          buttonVariants({ variant: 'outline', size: 'sm' }),
          'self-start',
        )}
      >
        {t('finishReviewsAction')}
      </span>
    </>
  );
};

const DecisionUpdatePostedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'decision/update-posted' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <>
      <span className="text-label">
        {t.rich('decisionUpdatePostedSummary', {
          authorName: snapshot.authorName,
          processName: snapshot.processName,
          name: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
          process: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        })}
      </span>
      <Excerpt text={snapshot.updateExcerpt} />
    </>
  );
};

const PhaseTransitionedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'decision/phase-transitioned' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <span className="text-label">
      {t.rich('phaseTransitionedSummary', {
        processName: snapshot.processName,
        fromPhaseName: snapshot.fromPhaseName,
        toPhaseName: snapshot.toPhaseName,
        process: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        from: (chunks) => <bdi>{chunks}</bdi>,
        to: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
      })}
    </span>
  );
};

const ProposalAdvancedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'proposal/advanced' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <span className="text-label">
      {t.rich('proposalAdvancedSummary', {
        proposalTitle: snapshot.proposalTitle,
        phaseName: snapshot.phaseName,
        processName: snapshot.processName,
        title: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        phase: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
        process: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
      })}
    </span>
  );
};

const ResultsAnnouncedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'decision/results-notified' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <span className="text-label">
      {t.rich('resultsAnnouncedSummary', {
        processName: snapshot.processName,
        process: (chunks) => <bdi className="font-medium">{chunks}</bdi>,
      })}
    </span>
  );
};

const ProposalResultRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'proposal/result-announced' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');
  const format = useFormatter();
  const tags = {
    proposalTitle: snapshot.proposalTitle,
    processName: snapshot.processName,
    title: (chunks: ReactNode) => <bdi className="font-medium">{chunks}</bdi>,
    process: (chunks: ReactNode) => <bdi className="font-medium">{chunks}</bdi>,
  };

  return (
    <span className="text-label">
      {snapshot.outcome === 'notSelected'
        ? t.rich('proposalNotSelectedSummary', tags)
        : snapshot.amount === null
          ? t.rich('proposalSelectedSummary', tags)
          : t.rich('proposalSelectedAwardSummary', {
              ...tags,
              amount: format.number(snapshot.amount, {
                style: 'currency',
                currency: snapshot.currency,
                minimumFractionDigits: 0,
              }),
            })}
    </span>
  );
};

const FLAGGED_SUMMARY_KEYS = {
  post: 'postFlaggedSummary',
  comment: 'commentFlaggedSummary',
  proposal: 'proposalFlaggedSummary',
  account: 'accountFlaggedSummary',
} as const satisfies Record<
  Extract<
    NotificationEncoded,
    { verb: 'content/flagged' }
  >['snapshot']['contentType'],
  string
>;

const ContentFlaggedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'content/flagged' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');

  return (
    <>
      <span className="text-label">
        {t(FLAGGED_SUMMARY_KEYS[snapshot.contentType])}
      </span>
      {snapshot.label ? <Excerpt text={snapshot.label} /> : null}
    </>
  );
};

const ProposalFollowedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'proposal/followed' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');
  const name = (chunks: ReactNode) => (
    <bdi className="font-medium">{chunks}</bdi>
  );

  return (
    <span className="text-label">
      {t.rich('proposalFollowedSummary', {
        followerName: snapshot.followerName,
        proposalTitle: snapshot.proposalTitle,
        name,
        title: name,
      })}
    </span>
  );
};

const ProfileFollowedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'profile/followed' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');
  const name = (chunks: ReactNode) => (
    <bdi className="font-medium">{chunks}</bdi>
  );

  return (
    <span className="text-label">
      {snapshot.followedOrgName === null
        ? t.rich('profileFollowedSummary', {
            followerName: snapshot.followerName,
            name,
          })
        : t.rich('profileFollowedOrgSummary', {
            followerName: snapshot.followerName,
            orgName: snapshot.followedOrgName,
            name,
            org: name,
          })}
    </span>
  );
};

const DecisionJoinedRow = ({
  snapshot,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'decision/joined' }
  >['snapshot'];
}) => {
  const t = useTranslations('notifications');
  const name = (chunks: ReactNode) => (
    <bdi className="font-medium">{chunks}</bdi>
  );

  return (
    <span className="text-label">
      {t.rich('decisionJoinedSummary', {
        joinerName: snapshot.joinerName,
        processName: snapshot.processName,
        name,
        process: name,
      })}
    </span>
  );
};

const ProfileInviteRow = ({
  snapshot,
  resolved,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'profile/invited' }
  >['snapshot'];
  resolved: boolean;
}) => {
  const t = useTranslations('notifications');
  const tShared = useTranslations();
  const utils = trpc.useUtils();
  const acceptInvite = trpc.profile.acceptInvite.useMutation();
  const declineInvite = trpc.profile.declineInvite.useMutation();
  const [answer, setAnswer] = useState<'accepted' | 'declined' | null>(null);
  const [isFresh, setIsFresh] = useState(false);
  const name = (chunks: ReactNode) => (
    <bdi className="font-medium">{chunks}</bdi>
  );

  useEffect(() => {
    if (!isFresh) {
      return;
    }
    const timeout = setTimeout(() => setIsFresh(false), CONFIRMATION_MS);
    return () => clearTimeout(timeout);
  }, [isFresh]);

  if (answer) {
    return (
      <span aria-live="polite" className="text-label" data-fresh={isFresh}>
        {t.rich(
          answer === 'accepted'
            ? 'inviteAcceptedSummary'
            : 'inviteDeclinedSummary',
          { profileName: snapshot.profileName, profile: name },
        )}
      </span>
    );
  }

  const isAnswering = acceptInvite.isPending || declineInvite.isPending;
  const input = { inviteId: snapshot.inviteId };

  return (
    <span aria-live="polite" className="flex flex-col gap-1">
      <span className="text-label">
        {t.rich('profileInvitedSummary', {
          inviterName: snapshot.inviterName,
          profileName: snapshot.profileName,
          inviter: name,
          profile: name,
        })}
      </span>
      {!resolved && (
        <span className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            loading={declineInvite.isPending}
            disabled={isAnswering}
            onClick={() =>
              declineInvite.mutate(input, {
                onSuccess: () => {
                  utils.account.listUserInvites.invalidate();
                  setAnswer('declined');
                },
                onError: () =>
                  toast.error(tShared('decisions.declineInviteError')),
              })
            }
          >
            {tShared('Decline')}
          </Button>
          <Button
            size="sm"
            loading={acceptInvite.isPending}
            disabled={isAnswering}
            onClick={() =>
              acceptInvite.mutate(input, {
                onSuccess: () => {
                  toast.success(tShared('decisions.acceptInviteSuccess'));
                  utils.account.listUserInvites.invalidate();
                  utils.decision.listDecisionProfiles.invalidate();
                  setAnswer('accepted');
                  setIsFresh(true);
                },
                onError: () =>
                  toast.error(tShared('decisions.acceptInviteError')),
              })
            }
          >
            {tShared('Accept')}
          </Button>
        </span>
      )}
    </span>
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
