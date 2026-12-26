import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import {
  EntityType,
  type ProjectHistoryEvent,
  type ProjectWithAccess,
} from '@op/api/encoders';
import { nextCursor } from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Skeleton } from '@op/sense/Skeleton';
import { type ReactNode, Suspense } from 'react';
import {
  LuArchive,
  LuArchiveRestore,
  LuBuilding2,
  LuCirclePause,
  LuCirclePlay,
  LuFileText,
  LuFlag,
  LuFolder,
  LuVote,
} from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { decisionProposalHref } from '@/components/decisions/proposalHrefs';

import { ProjectInlineStatus } from '../ProjectInlineStatus';
import { useProjectDates } from '../projectDates';
import {
  ProjectSideRow,
  ProjectSideRowsCard,
  ProjectSideSection,
} from './ProjectSideSection';
import { ProjectStewardNames } from './ProjectStewardNames';
import { getProjectHistoryInput } from './projectPageSections';

type HistoryProfile = NonNullable<ProjectHistoryEvent['profile']>;

/** The process and the proposals a project was made from. */
export type ProjectOrigin = {
  process: NonNullable<ProjectWithAccess['process']>;
  proposals: ProjectWithAccess['proposals'];
};

/** The History section: what happened to the project, newest first. */
export const ProjectHistoryCard = ({
  projectId,
  isFromScratch,
  origin,
}: {
  projectId: string;
  /** A project made from scratch says so on its created row. */
  isFromScratch: boolean;
  /** Links the created row to the proposals. Omit for none. */
  origin?: ProjectOrigin;
}) => {
  const t = useTranslations('projects.page');

  return (
    <ProjectSideSection title={t('historyHeading')}>
      <APIErrorBoundary
        fallbacks={{
          default: () => (
            <p role="alert" className="text-base text-muted-foreground">
              {t('historyLoadError')}
            </p>
          ),
        }}
      >
        <Suspense fallback={<ProjectHistorySkeleton />}>
          <ProjectHistoryCardSuspense
            projectId={projectId}
            isFromScratch={isFromScratch}
            origin={origin}
          />
        </Suspense>
      </APIErrorBoundary>
    </ProjectSideSection>
  );
};

const ProjectHistoryCardSuspense = ({
  projectId,
  isFromScratch,
  origin,
}: {
  projectId: string;
  isFromScratch: boolean;
  origin?: ProjectOrigin;
}) => {
  const t = useTranslations('projects.page');
  const tRoot = useTranslations();
  const [
    { pages },
    { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError },
  ] = trpc.projects.listHistory.useSuspenseInfiniteQuery(
    getProjectHistoryInput(projectId),
    { getNextPageParam: nextCursor },
  );

  // The query client does not retry, so after a failed page `hasNextPage`
  // stays true and the sentinel would fetch again with no end.
  const { ref, shouldShowTrigger } = useInfiniteScroll<HTMLDivElement>(
    fetchNextPage,
    { hasNextPage, isFetchingNextPage, enabled: !isFetchNextPageError },
  );

  const events = pages.flatMap((page) => page.items);

  return (
    <div className="flex flex-col gap-2">
      <ProjectSideRowsCard>
        {events.map((event) => (
          <ProjectHistoryRow
            key={event.id}
            event={event}
            isFromScratch={isFromScratch}
            origin={origin}
          />
        ))}
      </ProjectSideRowsCard>
      <div aria-live="polite">
        {isFetchNextPageError ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {t('historyLoadMoreError')}
            </p>
            <Button
              variant="outline"
              size="sm"
              loading={isFetchingNextPage}
              onClick={() => void fetchNextPage()}
            >
              {tRoot('Try again')}
            </Button>
          </div>
        ) : null}
        {!isFetchNextPageError && pages.length > 1 ? (
          <p className="sr-only">
            {t('historyLoadedCount', { count: events.length })}
          </p>
        ) : null}
      </div>
      {shouldShowTrigger ? (
        <div ref={ref}>
          {isFetchingNextPage ? <Skeleton className="h-12 w-full" /> : null}
        </div>
      ) : null}
    </div>
  );
};

const ProjectHistoryRow = ({
  event,
  isFromScratch,
  origin,
}: {
  event: ProjectHistoryEvent;
  isFromScratch: boolean;
  origin?: ProjectOrigin;
}) => {
  const t = useTranslations('projects.page');
  const { formatDate } = useProjectDates();
  const date = formatDate(event.occurredAt);
  const content = getProjectHistoryRowContent({ event, isFromScratch });

  if (!content) {
    return null;
  }

  const proposal =
    event.type === 'proposal_submitted' && origin
      ? origin.proposals.find(({ id }) => id === event.proposalId)
      : undefined;

  return (
    <ProjectSideRow className="flex flex-col gap-1">
      <p className="text-base">
        <ProjectHistoryTitle event={event} origin={origin} />
      </p>
      {event.type === 'archived' && event.note ? (
        <p
          dir="auto"
          className="line-clamp-3 text-base whitespace-pre-line text-muted-foreground ltr:text-left rtl:text-right"
        >
          {event.note}
        </p>
      ) : null}
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        {content.icon}
        {proposal && origin ? (
          <span>
            <ProposalInProcess proposal={proposal} process={origin.process} />
          </span>
        ) : null}
        {!proposal && content.isFromScratch
          ? t('historyFromScratchDetail', { date })
          : null}
        {!proposal && !content.isFromScratch ? date : null}
      </p>
    </ProjectSideRow>
  );
};

const ProjectHistoryTitle = ({
  event,
  origin,
}: {
  event: ProjectHistoryEvent;
  origin?: ProjectOrigin;
}) => {
  const t = useTranslations('projects.page');
  const { profile, status } = event;
  const profileLink = (chunks: ReactNode) =>
    profile ? (
      <ProjectHistoryProfileLink profile={profile}>
        {chunks}
      </ProjectHistoryProfileLink>
    ) : null;
  const name = profile?.name ?? '';

  switch (event.type) {
    case 'proposal_submitted':
      if (event.voteCount !== null) {
        return profile
          ? t.rich('historyProposalSubmittedAndSelected', {
              name,
              profile: profileLink,
              count: event.voteCount,
            })
          : t('historyProposalSubmittedAndSelectedNoActor', {
              count: event.voteCount,
            });
      }

      return profile
        ? t.rich('historyProposalSubmitted', { name, profile: profileLink })
        : t('historyProposalSubmittedNoActor');
    case 'proposal_selected':
      return t('historyProposalSelected', { count: event.voteCount ?? 0 });
    case 'created':
      return origin ? (
        <ProjectFromProposalsTitle event={event} origin={origin} />
      ) : (
        <ProjectFromScratchTitle event={event} />
      );
    case 'steward_added':
      return t.rich('historyStewardAsked', { name, profile: profileLink });
    case 'steward_joined':
      return t.rich('historyStewardJoined', { name, profile: profileLink });
    case 'steward_removed':
      return t.rich('historyStewardRemoved', { name, profile: profileLink });
    case 'status_changed': {
      if (!status) {
        return null;
      }
      const statusLabel = () => <ProjectInlineStatus status={status} />;
      return profile
        ? t.rich('historyStatusChanged', {
            name,
            profile: profileLink,
            status: statusLabel,
          })
        : t.rich('historyStatusChangedNoActor', { status: statusLabel });
    }
    case 'archived':
      return profile
        ? t.rich('historyArchived', { name, profile: profileLink })
        : t('historyArchivedNoActor');
    case 'restored':
      return profile
        ? t.rich('historyRestored', { name, profile: profileLink })
        : t('historyRestoredNoActor');
    case 'put_on_hold':
      return profile
        ? t.rich('historyPutOnHold', { name, profile: profileLink })
        : t('historyPutOnHoldNoActor');
    case 'resumed':
      return profile
        ? t.rich('historyResumed', { name, profile: profileLink })
        : t('historyResumedNoActor');
  }
};

/** The created row of a project made from scratch. */
const ProjectFromScratchTitle = ({ event }: { event: ProjectHistoryEvent }) => {
  const t = useTranslations('projects.page');
  const { profile, stewards } = event;

  if (stewards.length > 0) {
    return t.rich('historyCreatedByStewards', {
      names: () => <ProjectStewardNames stewards={stewards} />,
    });
  }

  return profile
    ? t.rich('historyCreatedByTitle', {
        name: profile.name,
        profile: (chunks) => (
          <ProjectHistoryProfileLink profile={profile}>
            {chunks}
          </ProjectHistoryProfileLink>
        ),
      })
    : t('historyCreatedTitle');
};

/**
 * The created row of a project made from proposals. Only an organization that
 * runs the process is said to have run it.
 */
const ProjectFromProposalsTitle = ({
  event,
  origin,
}: {
  event: ProjectHistoryEvent;
  origin: ProjectOrigin;
}) => {
  const t = useTranslations('projects.page');
  const { profile, stewards } = event;
  const count = origin.proposals.length;
  const isCombined = count > 1;
  const names = () => <ProjectStewardNames stewards={stewards} />;
  const profileLink = (chunks: ReactNode) =>
    profile ? (
      <ProjectHistoryProfileLink profile={profile}>
        {chunks}
      </ProjectHistoryProfileLink>
    ) : null;

  if (stewards.length > 0) {
    if (isCombined) {
      return origin.process.isRunByOrganization
        ? t.rich('historyCombinedByStewards', { names, count })
        : t.rich('historyCombinedByChosenStewards', { names, count });
    }

    return origin.process.isRunByOrganization
      ? t.rich('historyTurnedIntoProjectByStewards', { names })
      : t.rich('historyTurnedIntoProjectByChosenStewards', { names });
  }

  if (!profile) {
    return isCombined
      ? t('historyCombinedNoActor', { count })
      : t('historyTurnedIntoProjectNoActor');
  }

  return isCombined
    ? t.rich('historyCombinedTitle', {
        name: profile.name,
        profile: profileLink,
        count,
      })
    : t.rich('historyTurnedIntoProjectTitle', {
        name: profile.name,
        profile: profileLink,
      });
};

const ProjectHistoryProfileLink = ({
  profile,
  children,
}: {
  profile: HistoryProfile;
  children: ReactNode;
}) =>
  profile.isAnonymous ? (
    <bdi>{children}</bdi>
  ) : (
    <Link
      href={
        profile.type === EntityType.INDIVIDUAL
          ? `/profile/${profile.slug}`
          : `/org/${profile.slug}`
      }
      className="text-current hover:underline"
    >
      <bdi>{children}</bdi>
    </Link>
  );

/** A proposal the project was made from, in its process. */
const ProposalInProcess = ({
  proposal,
  process,
}: {
  proposal: ProjectOrigin['proposals'][number];
  process: ProjectOrigin['process'];
}) => {
  const t = useTranslations('projects.page');
  const processName = <bdi>{process.name}</bdi>;

  return t.rich('historyProposalInProcess', {
    proposal: () =>
      process.slug ? (
        <Link
          href={decisionProposalHref({
            decisionSlug: process.slug,
            profileId: proposal.profileId,
          })}
          className="text-current underline"
        >
          <bdi>{proposal.title}</bdi>
        </Link>
      ) : (
        <bdi>{proposal.title}</bdi>
      ),
    process: () =>
      process.slug ? (
        <Link
          href={`/decisions/${process.slug}`}
          className="text-current underline"
        >
          {processName}
        </Link>
      ) : (
        processName
      ),
  });
};

const ProjectHistorySkeleton = () => (
  <ProjectSideRowsCard>
    {[0, 1].map((index) => (
      <ProjectSideRow key={index} className="flex flex-col gap-2">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </ProjectSideRow>
    ))}
  </ProjectSideRowsCard>
);

/**
 * The icon of a row, and whether its date line says the project is not from a
 * decision process. Null for a steward event whose organization is gone.
 */
const getProjectHistoryRowContent = ({
  event,
  isFromScratch,
}: {
  event: ProjectHistoryEvent;
  isFromScratch: boolean;
}): { icon: ReactNode; isFromScratch: boolean } | null => {
  const iconClassName = 'size-4 shrink-0';

  switch (event.type) {
    case 'proposal_submitted':
      return {
        icon: <LuFileText aria-hidden className={iconClassName} />,
        isFromScratch: false,
      };
    case 'proposal_selected':
      return {
        icon: <LuVote aria-hidden className={iconClassName} />,
        isFromScratch: false,
      };
    case 'created':
      return {
        icon: <LuFolder aria-hidden className={iconClassName} />,
        isFromScratch,
      };
    case 'steward_added':
    case 'steward_joined':
    case 'steward_removed':
      return event.profile
        ? {
            icon: <LuBuilding2 aria-hidden className={iconClassName} />,
            isFromScratch: false,
          }
        : null;
    case 'status_changed':
      return {
        icon: <LuFlag aria-hidden className={iconClassName} />,
        isFromScratch: false,
      };
    case 'archived':
      return {
        icon: <LuArchive aria-hidden className={iconClassName} />,
        isFromScratch: false,
      };
    case 'restored':
      return {
        icon: <LuArchiveRestore aria-hidden className={iconClassName} />,
        isFromScratch: false,
      };
    case 'put_on_hold':
      return {
        icon: <LuCirclePause aria-hidden className={iconClassName} />,
        isFromScratch: false,
      };
    case 'resumed':
      return {
        icon: <LuCirclePlay aria-hidden className={iconClassName} />,
        isFromScratch: false,
      };
  }
};
