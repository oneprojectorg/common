'use client';

import { trpc } from '@op/api/client';
import type { NotificationEncoded } from '@op/api/encoders';
import { RejectionReason } from '@op/common/client';
import { Button, buttonVariants } from '@op/sense/Button';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { useFormatter } from 'next-intl';
import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { useTranslations } from '@/lib/i18n';

const CONFIRMATION_MS = 2500;

export const RowActionsTarget = createContext<HTMLElement | null>(null);

export const NotificationRowContent = ({
  notification,
}: {
  notification: NotificationEncoded;
}) => {
  const { verb } = notification;
  switch (verb) {
    case 'proposalComment/posted':
      return (
        <ProposalCommentRow
          snapshot={notification.snapshot}
          group={notification.group}
        />
      );
    case 'comment/posted':
      return (
        <PostCommentRow
          snapshot={notification.snapshot}
          group={notification.group}
        />
      );
    case 'post/reaction-added':
      return (
        <PostReactionRow
          snapshot={notification.snapshot}
          group={notification.group}
        />
      );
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
  group,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'proposalComment/posted' }
  >['snapshot'];
  group: NotificationEncoded['group'];
}) => {
  const t = useTranslations('notifications');

  return (
    <RowText
      subject={useGroupSubject(snapshot.commenterName, group)}
      description={t.rich('proposalCommentDescription', {
        proposalTitle: snapshot.proposalTitle,
        title: emphasize,
      })}
    />
  );
};

const PostCommentRow = ({
  snapshot,
  group,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'comment/posted' }
  >['snapshot'];
  group: NotificationEncoded['group'];
}) => {
  const t = useTranslations('notifications');

  return (
    <RowText
      subject={useGroupSubject(snapshot.commenterName, group)}
      description={t('postCommentDescription')}
    />
  );
};

const PostReactionRow = ({
  snapshot,
  group,
}: {
  snapshot: Extract<
    NotificationEncoded,
    { verb: 'post/reaction-added' }
  >['snapshot'];
  group: NotificationEncoded['group'];
}) => {
  const t = useTranslations('notifications');

  return (
    <RowText
      subject={useGroupSubject(snapshot.reactorName, group)}
      description={t(
        snapshot.reactionType === 'like'
          ? 'postLikedDescription'
          : 'postReactedDescription',
      )}
    />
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

  if (resolved) {
    return (
      <Sentence>
        {t.rich('revisionResubmittedSummary', {
          proposalTitle: snapshot.proposalTitle,
          title: emphasize,
        })}
      </Sentence>
    );
  }

  return (
    <>
      <RowText
        subject={snapshot.proposalTitle}
        description={t.rich('revisionRequestedDescription', {
          processName: snapshot.processName,
          process: emphasize,
        })}
      />
      <RowAction>{t('reviseProposalAction')}</RowAction>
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

  if (resolved) {
    return (
      <Sentence>
        {t.rich('proposalReviewedSummary', {
          proposalTitle: snapshot.proposalTitle,
          title: emphasize,
        })}
      </Sentence>
    );
  }

  return (
    <>
      <RowText
        subject={snapshot.authorName}
        description={t.rich('revisionSubmittedDescription', {
          proposalTitle: snapshot.proposalTitle,
          title: emphasize,
        })}
      />
      <RowAction>{t('reviewAgainAction')}</RowAction>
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

  return (
    <RowText
      subject={snapshot.sourceTitle}
      description={t.rich(
        snapshot.audience === 'source'
          ? 'proposalMergedDescription'
          : 'proposalMergedIntoYoursDescription',
        { targetTitle: snapshot.targetTitle, target: emphasize },
      )}
    />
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
      <RowText
        subject={snapshot.proposalTitle}
        description={t.rich('proposalRejectedDescription', {
          processName: snapshot.processName,
          process: emphasize,
        })}
      />
      <p className="text-label text-muted-foreground">
        {t(REJECTION_REASON_KEYS[snapshot.reason])}
      </p>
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
    <RowText
      subject={snapshot.proposalTitle}
      description={t.rich('proposalSubmittedDescription', {
        processName: snapshot.processName,
        process: emphasize,
      })}
    />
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

  if (resolved) {
    return (
      <Sentence>
        {t.rich('reviewsFinishedSummary', {
          processName: snapshot.processName,
          process: emphasize,
        })}
      </Sentence>
    );
  }

  return (
    <>
      <RowText
        subject={snapshot.processName}
        description={t('reviewsLeftDescription', {
          remainingCount: snapshot.remainingCount,
        })}
      />
      <RowAction>{t('finishReviewsAction')}</RowAction>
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
    <RowText
      subject={snapshot.processName}
      description={t.rich('decisionUpdatePostedDescription', {
        authorName: snapshot.authorName,
        name: emphasize,
      })}
    />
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
    <RowText
      subject={snapshot.processName}
      description={t.rich('phaseTransitionedDescription', {
        fromPhaseName: snapshot.fromPhaseName,
        toPhaseName: snapshot.toPhaseName,
        from: (chunks) => <bdi>{chunks}</bdi>,
        to: emphasize,
      })}
    />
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
    <RowText
      subject={snapshot.proposalTitle}
      description={t.rich('proposalAdvancedDescription', {
        phaseName: snapshot.phaseName,
        processName: snapshot.processName,
        phase: emphasize,
        process: emphasize,
      })}
    />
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
    <RowText
      subject={snapshot.processName}
      description={t('resultsAnnouncedDescription')}
    />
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
  const tags = { processName: snapshot.processName, process: emphasize };

  return (
    <RowText
      subject={snapshot.proposalTitle}
      description={
        snapshot.outcome === 'notSelected'
          ? t.rich('proposalNotSelectedDescription', tags)
          : snapshot.amount === null
            ? t.rich('proposalSelectedDescription', tags)
            : t.rich('proposalSelectedAwardDescription', {
                ...tags,
                amount: format.number(snapshot.amount, {
                  style: 'currency',
                  currency: snapshot.currency,
                  minimumFractionDigits: 0,
                }),
              })
      }
    />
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
    <RowText
      subject={t('moderationSubject')}
      description={
        snapshot.contentType === 'proposal' && snapshot.label
          ? t.rich('proposalFlaggedTitledSummary', {
              proposalTitle: snapshot.label,
              title: emphasize,
            })
          : t(FLAGGED_SUMMARY_KEYS[snapshot.contentType])
      }
    />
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

  return (
    <RowText
      subject={snapshot.followerName}
      description={t.rich('proposalFollowedDescription', {
        proposalTitle: snapshot.proposalTitle,
        title: emphasize,
      })}
    />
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

  return (
    <RowText
      subject={snapshot.followerName}
      description={
        snapshot.followedOrgName === null
          ? t('profileFollowedDescription')
          : t.rich('profileFollowedOrgDescription', {
              orgName: snapshot.followedOrgName,
              org: emphasize,
            })
      }
    />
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

  return (
    <RowText
      subject={snapshot.joinerName}
      description={t.rich('decisionJoinedDescription', {
        processName: snapshot.processName,
        process: emphasize,
      })}
    />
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

  useEffect(() => {
    if (!isFresh) {
      return;
    }
    const timeout = setTimeout(() => setIsFresh(false), CONFIRMATION_MS);
    return () => clearTimeout(timeout);
  }, [isFresh]);

  if (answer) {
    return (
      <div aria-live="polite" data-fresh={isFresh}>
        <p className="text-label">
          {t.rich(
            answer === 'accepted'
              ? 'inviteAcceptedSummary'
              : 'inviteDeclinedSummary',
            { profileName: snapshot.profileName, profile: emphasize },
          )}
        </p>
      </div>
    );
  }

  const isAnswering = acceptInvite.isPending || declineInvite.isPending;
  const input = { inviteId: snapshot.inviteId };

  return (
    <div aria-live="polite" className="flex flex-col gap-1">
      <RowText
        subject={snapshot.inviterName}
        description={t.rich('profileInvitedDescription', {
          profileName: snapshot.profileName,
          profile: emphasize,
        })}
      />
      {!resolved && (
        <RowActions>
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
        </RowActions>
      )}
    </div>
  );
};

const RowText = ({
  subject,
  description,
}: {
  subject: ReactNode;
  description: ReactNode;
}) => (
  <>
    <p className="text-label font-medium text-foreground">
      <bdi>{subject}</bdi>
    </p>
    <p className="text-label text-muted-foreground">{description}</p>
  </>
);

const Sentence = ({ children }: { children: ReactNode }) => (
  <p className="text-label">{children}</p>
);

const RowAction = ({ children }: { children: ReactNode }) => (
  <RowActions>
    <span
      className={cn(
        buttonVariants({ variant: 'outline', size: 'sm' }),
        'self-start',
      )}
    >
      {children}
    </span>
  </RowActions>
);

const RowActions = ({ children }: { children: ReactNode }) => {
  const target = useContext(RowActionsTarget);

  if (target) {
    return createPortal(children, target);
  }

  return <span className="flex gap-2">{children}</span>;
};

const emphasize = (chunks: ReactNode) => (
  <bdi className="font-medium">{chunks}</bdi>
);

// The newest actor's name stands for the group, as in "Noah Park and 2 others".
const useGroupSubject = (
  name: string,
  group: NotificationEncoded['group'],
): string => {
  const t = useTranslations('notifications');
  const others = (group?.actorCount ?? 1) - 1;

  return others > 0 ? t('groupedSubject', { name, count: others }) : name;
};
