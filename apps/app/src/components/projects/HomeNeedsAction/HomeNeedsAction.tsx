'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { getPublicUrl } from '@/utils';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import { trpc } from '@op/api/client';
import type {
  ProcessWithUnconvertedProposals,
  StewardshipAsk,
} from '@op/api/encoders';
import { PAGE_LIMIT } from '@op/common/client';
import { useRelativeTime } from '@op/hooks';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import { Header2 } from '@op/sense/Header';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@op/sense/Item';
import {
  NotificationPanel,
  NotificationPanelList,
} from '@op/sense/NotificationPanel';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { getGradientForString } from '@op/styles/constants';
import Image from 'next/image';
import { type ReactNode, Suspense, useEffect, useState } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';

import { PROJECTS_FEATURE_FLAG } from '../featureFlag';
import { getProjectPath } from '../paths';
import { trackProcessProjectsSetupSelected } from './homeNeedsActionAnalytics';

type AnswerTone = 'accepted' | 'declined';

type AnsweredAsk = {
  ask: StewardshipAsk;
  tone: AnswerTone;
  isFresh: boolean;
  /** Where the row was in the list when it was answered. */
  position: number;
};

/** How long an accepted row keeps its tint, then how long an answered row stays. */
const ANSWER_TINT_MS = 1800;
const ANSWER_LINGER_MS = 3600;

/**
 * The Projects rows of Home's "Needs your action": processes whose selected
 * proposals have no project yet, and stewardship asks the viewer may answer.
 * Renders nothing while the projects flag is off, or when there is no row.
 */
export const HomeNeedsAction = () => {
  const isEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);

  if (!isEnabled) {
    return null;
  }

  return (
    <APIErrorBoundary fallbacks={{ default: () => null }}>
      <Suspense fallback={null}>
        <HomeNeedsActionSuspense />
      </Suspense>
    </APIErrorBoundary>
  );
};

const HomeNeedsActionSuspense = () => {
  const t = useTranslations('projects.home');
  const [[processes, asks]] = trpc.useSuspenseQueries((queries) => [
    queries.projects.listProcessesWithUnconvertedProposals({
      limit: PAGE_LIMIT.sm,
    }),
    queries.projects.listStewardshipAsks({ limit: PAGE_LIMIT.sm }),
  ]);
  const { answeredAsks, answerAsk } = useAnsweredAsks();
  const askRows = mergeAnsweredAsks({ asks: asks.items, answeredAsks });

  if (processes.items.length === 0 && askRows.length === 0) {
    return null;
  }

  return (
    <NotificationPanel>
      <Header2 className="text-label font-normal">
        {t('needsActionHeading')}
      </Header2>
      <NotificationPanelList>
        {processes.items.map((process) => (
          <ProcessSetupRow key={process.processInstanceId} process={process} />
        ))}
        {askRows.map(({ ask, answer }, position) => (
          <StewardshipAskRow
            key={ask.id}
            ask={ask}
            answer={answer}
            onAnswered={(tone) => answerAsk({ ask, tone, position })}
          />
        ))}
      </NotificationPanelList>
    </NotificationPanel>
  );
};

const ProcessSetupRow = ({
  process,
}: {
  process: ProcessWithUnconvertedProposals;
}) => {
  const t = useTranslations('projects.home');
  const coverUrl = getPublicUrl(process.heroImage);
  const setupPath = `/decisions/${process.slug}/current`;
  const trackSetupSelected = () =>
    trackProcessProjectsSetupSelected({
      processInstanceId: process.processInstanceId,
      unconvertedProposalCount: process.unconvertedProposalCount,
      source: 'home',
    });

  return (
    <NeedsActionRow
      at={process.selectedAt}
      media={
        <ItemMedia
          variant="image"
          className={cn('relative', getGradientForString(process.name))}
        >
          {coverUrl ? <Image src={coverUrl} alt="" fill sizes="2rem" /> : null}
        </ItemMedia>
      }
      actions={
        <ButtonLink href={setupPath} size="sm" onClick={trackSetupSelected}>
          {t('setUpProjects')}
        </ButtonLink>
      }
    >
      <ItemTitle className="w-full">
        <Link
          href={setupPath}
          className="truncate hover:underline"
          dir="auto"
          onClick={trackSetupSelected}
        >
          {process.name}
        </Link>
      </ItemTitle>
      <ItemDescription className="text-sm">
        {t('unconvertedProposals', {
          count: process.unconvertedProposalCount,
        })}
      </ItemDescription>
    </NeedsActionRow>
  );
};

const StewardshipAskRow = ({
  ask,
  answer,
  onAnswered,
}: {
  ask: StewardshipAsk;
  answer?: Omit<AnsweredAsk, 'ask'>;
  onAnswered: (tone: AnswerTone) => void;
}) => {
  const t = useTranslations('projects.home');
  const tRoot = useTranslations();
  const { acceptStewardships, removeStewards } =
    useStewardshipAnswerMutations();
  const asker = ask.askerOrganization ?? ask.stewardProfile;
  const variables = {
    projectId: ask.project.id,
    stewardProfileIds: [ask.stewardProfile.id],
  };
  const isAnswering = acceptStewardships.isPending || removeStewards.isPending;
  const names = {
    organizationName: ask.stewardProfile.name,
    projectName: ask.project.name,
    name: (chunks: ReactNode) => <bdi className="font-strong">{chunks}</bdi>,
  };

  return (
    <NeedsActionRow
      at={answer ? null : ask.askedAt}
      isUnread={!answer}
      className={cn(
        answer?.isFresh && answer.tone === 'accepted' && 'bg-accent',
      )}
      media={
        answer ? null : (
          <ItemMedia>
            <ProfileAvatar
              name={asker.name}
              {...getAvatarImageProps(getPublicUrl(asker.avatarImage?.name))}
              alt=""
              size="sm"
            />
          </ItemMedia>
        )
      }
      actions={
        answer ? null : (
          <>
            <Button
              variant="outline"
              size="sm"
              loading={removeStewards.isPending}
              disabled={isAnswering}
              onClick={() =>
                removeStewards.mutate(variables, {
                  onSuccess: () => onAnswered('declined'),
                })
              }
            >
              {tRoot('Decline')}
            </Button>
            <Button
              size="sm"
              loading={acceptStewardships.isPending}
              disabled={isAnswering}
              onClick={() =>
                acceptStewardships.mutate(variables, {
                  onSuccess: () => onAnswered('accepted'),
                })
              }
            >
              {tRoot('Accept')}
            </Button>
          </>
        )
      }
    >
      <div aria-live="polite" className="flex flex-col gap-1">
        {answer ? (
          <ItemTitle
            className={cn(
              'line-clamp-none font-normal',
              answer.tone === 'declined' && 'text-muted-foreground',
            )}
          >
            <span>
              {answer.tone === 'accepted'
                ? t.rich('stewardshipAccepted', names)
                : t.rich('stewardshipDeclined', names)}
            </span>
          </ItemTitle>
        ) : (
          <>
            <ItemTitle className="w-full">
              <Link
                href={getProjectPath(ask.project.slug)}
                className="truncate hover:underline"
                dir="auto"
              >
                {asker.name}
              </Link>
            </ItemTitle>
            <ItemDescription className="text-sm">
              {t.rich('stewardshipAskDescription', {
                ...names,
                name: (chunks: ReactNode) => <bdi>{chunks}</bdi>,
              })}
            </ItemDescription>
          </>
        )}
      </div>
    </NeedsActionRow>
  );
};

/** One row of the section: unread dot, media, content, time and actions. */
const NeedsActionRow = ({
  at,
  isUnread = true,
  media,
  actions,
  className,
  children,
}: {
  at: string | null;
  isUnread?: boolean;
  media: ReactNode;
  actions: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <Item
    render={<li />}
    size="sm"
    className={cn(
      'gap-3 rounded-none border-x-0 border-t-0 border-b border-border last:border-b-0 motion-safe:duration-500',
      className,
    )}
  >
    <span
      aria-hidden
      className={cn(
        'size-2 flex-none rounded-full',
        isUnread ? 'bg-primary' : 'bg-transparent',
      )}
    />
    {media}
    <ItemContent className="min-w-0 basis-0">{children}</ItemContent>
    {at ? <RowTime at={at} /> : null}
    {actions ? (
      <ItemActions className="w-full justify-start ps-5 sm:w-auto sm:justify-end sm:ps-0">
        {actions}
      </ItemActions>
    ) : null}
  </Item>
);

const RowTime = ({ at }: { at: string }) => {
  const relativeTime = useRelativeTime(at, { style: 'long' });

  return (
    <time dateTime={at} className="text-sm text-muted-foreground">
      {relativeTime}
    </time>
  );
};

/**
 * Keeps each answered ask on screen with its confirmation after the list
 * drops it: tinted at first when accepted, then gone.
 */
const useAnsweredAsks = () => {
  const [answeredAsks, setAnsweredAsks] = useState<AnsweredAsk[]>([]);

  useEffect(() => {
    if (answeredAsks.length === 0) {
      return;
    }

    const timers = answeredAsks.flatMap(({ ask, isFresh }) => [
      ...(isFresh
        ? [
            setTimeout(
              () =>
                setAnsweredAsks((current) =>
                  current.map((answered) =>
                    answered.ask.id === ask.id
                      ? { ...answered, isFresh: false }
                      : answered,
                  ),
                ),
              ANSWER_TINT_MS,
            ),
          ]
        : [
            setTimeout(
              () =>
                setAnsweredAsks((current) =>
                  current.filter((answered) => answered.ask.id !== ask.id),
                ),
              ANSWER_LINGER_MS - ANSWER_TINT_MS,
            ),
          ]),
    ]);

    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [answeredAsks]);

  return {
    answeredAsks,
    answerAsk: ({ ask, tone, position }: Omit<AnsweredAsk, 'isFresh'>) =>
      setAnsweredAsks((current) => [
        ...current.filter((answered) => answered.ask.id !== ask.id),
        { ask, tone, position, isFresh: true },
      ]),
  };
};

/**
 * The asks of the page, each with its answer when it has one. An answered
 * ask that the refetched page no longer holds goes back where it was.
 */
const mergeAnsweredAsks = ({
  asks,
  answeredAsks,
}: {
  asks: StewardshipAsk[];
  answeredAsks: AnsweredAsk[];
}): Array<{ ask: StewardshipAsk; answer?: Omit<AnsweredAsk, 'ask'> }> => {
  const pageIds = new Set(asks.map(({ id }) => id));
  const merged = [...asks];

  answeredAsks.forEach(({ ask, position }) => {
    if (!pageIds.has(ask.id)) {
      merged.splice(position, 0, ask);
    }
  });

  const answersById = new Map(
    answeredAsks.map(({ ask, ...answer }) => [ask.id, answer]),
  );

  return merged.map((ask) => ({ ask, answer: answersById.get(ask.id) }));
};

/** Accept and decline. On error the row stays and a toast says so. */
const useStewardshipAnswerMutations = () => {
  const t = useTranslations('projects.edit');
  const utils = trpc.useUtils();
  const handlers = {
    onSuccess: () => {
      void utils.projects.listStewardshipAsks.invalidate();
    },
    onError: (error: unknown) => {
      logger.error('Answering a project steward ask failed', { error });
      toast.error(t('saveError'));
    },
  };

  return {
    acceptStewardships: trpc.projects.acceptStewardships.useMutation(handlers),
    removeStewards: trpc.projects.removeStewards.useMutation(handlers),
  };
};
