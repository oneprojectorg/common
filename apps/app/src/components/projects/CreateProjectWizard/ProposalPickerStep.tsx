'use client';

import { getPublicUrl } from '@/utils';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { UnconvertedProposal } from '@op/api/encoders';
import { nextCursor } from '@op/common/client';
import { useDebounce, useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { Header2 } from '@op/sense/Header';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@op/sense/Item';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { Skeleton } from '@op/sense/Skeleton';
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  Suspense,
  useDeferredValue,
  useState,
} from 'react';
import { LuFileText, LuSearch } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { SearchField } from '@/components/SearchField';
import { StepHeading } from '@/components/decisions/CreateProcessWizard/StepHeading';

import {
  ProjectSideRow,
  ProjectSideRowsCard,
} from '../ProjectPage/ProjectSideSection';
import type { ProposalSource } from './CreateProjectFlow';
import { ProposalDetailLine } from './ProposalDetailLine';

const SEARCH_DEBOUNCE_MS = 200;

/**
 * The "Which proposal?" step: a search of the selected proposals the person
 * may turn into a project, or, once one is picked, its card and the history
 * that comes with it.
 */
export function ProposalPickerStep({
  pickedProposal,
  onPick,
}: {
  pickedProposal: ProposalSource | null;
  /** Called with the picked proposal, or with null to pick another. */
  onPick: (proposal: ProposalSource | null) => void;
}) {
  const t = useTranslations('projects.createWizard');
  // The control the person used unmounts, so its successor takes the focus.
  const [focusAfter, setFocusAfter] = useState<'pick' | 'change' | null>(null);

  const pick = (proposal: ProposalSource) => {
    setFocusAfter('pick');
    onPick(proposal);
  };

  const change = () => {
    setFocusAfter('change');
    onPick(null);
  };

  return (
    <div className="flex flex-col gap-6">
      <StepHeading
        title={t('proposalStepHeading')}
        description={t('proposalStepDescription')}
      />
      {pickedProposal ? (
        <APIErrorBoundary
          fallbacks={{
            default: () => <PickedProposalError onChange={change} />,
          }}
        >
          <Suspense fallback={<Skeleton className="h-40 w-full" />}>
            <PickedProposal
              proposal={pickedProposal}
              onChange={change}
              isChangeFocused={focusAfter === 'pick'}
            />
          </Suspense>
        </APIErrorBoundary>
      ) : (
        <ProposalSearch
          onPick={pick}
          isSearchFocused={focusAfter === 'change'}
        />
      )}
    </div>
  );
}

function ProposalSearch({
  onPick,
  isSearchFocused,
}: {
  onPick: (proposal: ProposalSource) => void;
  isSearchFocused: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tRoot = useTranslations();
  const [query, setQuery] = useState('');
  const [debouncedQuery] = useDebounce(query.trim(), SEARCH_DEBOUNCE_MS);
  // The list keeps the last results while the next search loads.
  const deferredQuery = useDeferredValue(debouncedQuery);

  // Escape clears the search, and Enter does not submit the step.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLInputElement)) {
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
    } else if (event.key === 'Escape' && query) {
      setQuery('');
    }
  };

  return (
    <div className="flex flex-col gap-3" onKeyDown={handleKeyDown}>
      <SearchField
        value={query}
        onChange={setQuery}
        isPending={query.trim() !== deferredQuery}
        label={t('proposalSearchLabel')}
        autoFocus={isSearchFocused}
        className="bg-background md:w-full"
      />
      <APIErrorBoundary
        fallbacks={{
          default: ({ resetErrorBoundary }) => (
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {t('proposalLoadError')}
              </p>
              <Button variant="outline" size="sm" onClick={resetErrorBoundary}>
                {tRoot('Try again')}
              </Button>
            </div>
          ),
        }}
      >
        <Suspense fallback={<ProposalListSkeleton />}>
          <ProposalList query={deferredQuery} onPick={onPick} />
        </Suspense>
      </APIErrorBoundary>
    </div>
  );
}

function ProposalList({
  query,
  onPick,
}: {
  query: string;
  onPick: (proposal: ProposalSource) => void;
}) {
  const t = useTranslations('projects.createWizard');
  const [
    { pages },
    { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError },
  ] = trpc.projects.listUnconvertedProposals.useSuspenseInfiniteQuery(
    { query: query || undefined },
    { getNextPageParam: nextCursor },
  );
  const { ref, shouldShowTrigger } = useInfiniteScroll<HTMLDivElement>(
    fetchNextPage,
    { hasNextPage, isFetchingNextPage, enabled: !isFetchNextPageError },
  );
  const proposals = pages.flatMap((page) => page.items);

  let content: ReactNode;
  if (proposals.length > 0) {
    content = (
      <ul className="flex flex-col gap-2">
        {proposals.map((proposal) => (
          <li key={proposal.proposalId}>
            <ProposalRow
              proposal={proposal}
              onPick={() =>
                onPick({
                  processInstanceId: proposal.processInstanceId,
                  proposalId: proposal.proposalId,
                })
              }
            />
          </li>
        ))}
      </ul>
    );
  } else if (query) {
    content = (
      <ProposalsEmptyState
        icon={<LuSearch aria-hidden />}
        title={t('proposalNoMatchTitle')}
        description={t('proposalNoMatchDescription')}
      />
    );
  } else {
    content = (
      <ProposalsEmptyState
        icon={<LuFileText aria-hidden />}
        title={t('proposalEmptyTitle')}
        description={t('proposalEmptyDescription')}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p aria-live="polite" className="sr-only">
        {t('proposalResultCount', { count: proposals.length })}
      </p>
      {content}
      {isFetchNextPageError ? (
        <p className="text-sm text-muted-foreground">
          {t('proposalLoadMoreError')}
        </p>
      ) : null}
      {shouldShowTrigger ? (
        <div ref={ref}>
          {isFetchingNextPage ? <Skeleton className="h-16 w-full" /> : null}
        </div>
      ) : null}
    </div>
  );
}

function ProposalRow({
  proposal,
  onPick,
}: {
  proposal: UnconvertedProposal;
  onPick: () => void;
}) {
  const t = useTranslations('projects.createWizard');
  const tProposal = useTranslations('projects.fromProposal');
  const { submittedBy } = proposal;
  const parts: Array<{ key: string; content: ReactNode }> = [
    { key: 'process', content: <bdi>{proposal.processName}</bdi> },
  ];

  if (proposal.voteCount != null) {
    parts.push({
      key: 'votes',
      content: tProposal('voteCount', { count: proposal.voteCount }),
    });
  }

  if (submittedBy) {
    parts.push({
      key: 'submittedBy',
      content: tProposal.rich('submittedBy', {
        name: submittedBy.name,
        bdi: (chunks) => <bdi>{chunks}</bdi>,
      }),
    });
  }

  return (
    <Item variant="outline" className="bg-background">
      <ItemMedia>
        <ProfileAvatar
          name={submittedBy?.name ?? proposal.title}
          src={getPublicUrl(submittedBy?.avatarImageName)}
          alt=""
          size="lg"
        />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle
          dir="auto"
          className="block w-full truncate ltr:text-left rtl:text-right"
        >
          {proposal.title}
        </ItemTitle>
        <ItemDescription>
          {parts.map(({ key, content }, index) => (
            <Fragment key={key}>
              {index > 0 ? ' · ' : null}
              {content}
            </Fragment>
          ))}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={t('proposalPickLabel', { title: proposal.title })}
          onClick={onPick}
        >
          {t('proposalPickAction')}
        </Button>
      </ItemActions>
    </Item>
  );
}

function PickedProposal({
  proposal,
  onChange,
  isChangeFocused,
}: {
  proposal: ProposalSource;
  onChange: () => void;
  isChangeFocused: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tPage = useTranslations('projects.page');
  const [prefill] = trpc.projects.getProposalPrefill.useSuspenseQuery({
    processInstanceId: proposal.processInstanceId,
    proposalIds: [proposal.proposalId],
  });
  const { voteCount, submittedBy } = prefill.proposal;
  const submitter = () => <bdi>{submittedBy?.name}</bdi>;

  let historyTitle: ReactNode;
  if (voteCount != null) {
    historyTitle = submittedBy
      ? tPage.rich('historyProposalSubmittedAndSelected', {
          name: submittedBy.name,
          profile: submitter,
          count: voteCount,
        })
      : tPage('historyProposalSubmittedAndSelectedNoActor', {
          count: voteCount,
        });
  } else {
    historyTitle = submittedBy
      ? tPage.rich('historyProposalSubmitted', {
          name: submittedBy.name,
          profile: submitter,
        })
      : tPage('historyProposalSubmittedNoActor');
  }

  return (
    <div className="flex flex-col gap-6">
      <Item variant="outline" className="bg-background">
        <ItemContent className="min-w-0">
          <ItemTitle
            dir="auto"
            className="block w-full truncate ltr:text-left rtl:text-right"
          >
            {prefill.name}
          </ItemTitle>
          <ItemDescription>
            <ProposalDetailLine proposal={prefill.proposal} />
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t('proposalChangeLabel')}
            autoFocus={isChangeFocused}
            onClick={onChange}
          >
            {t('proposalChangeAction')}
          </Button>
        </ItemActions>
      </Item>
      <section
        aria-labelledby="project-proposal-history"
        className="flex flex-col gap-2"
      >
        <Header2
          id="project-proposal-history"
          className="font-sans text-base font-strong"
        >
          {t('proposalHistoryTitle')}
        </Header2>
        <ProjectSideRowsCard>
          <ProjectSideRow className="flex flex-col gap-1">
            <p className="text-base">{historyTitle}</p>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LuFileText aria-hidden className="size-4 shrink-0" />
              <span>
                {tPage.rich('historyProposalInProcess', {
                  proposal: () => <bdi>{prefill.name}</bdi>,
                  process: () => <bdi>{prefill.process.name}</bdi>,
                })}
              </span>
            </p>
          </ProjectSideRow>
        </ProjectSideRowsCard>
      </section>
    </div>
  );
}

function PickedProposalError({ onChange }: { onChange: () => void }) {
  const t = useTranslations('projects.createWizard');

  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">
        {t('proposalPickedLoadError')}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onChange}>
        {t('proposalChangeAction')}
      </Button>
    </div>
  );
}

function ProposalsEmptyState({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <Empty className="border bg-background">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle render={<h2 />}>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function ProposalListSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      {[0, 1, 2].map((index) => (
        <Skeleton key={index} className="h-16 w-full" />
      ))}
    </div>
  );
}
