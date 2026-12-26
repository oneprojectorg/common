'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense, lazy } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  DecisionResultsTabPanel,
  DecisionResultsTabTrigger,
} from '@/components/decisions/DecisionResultsTabs';

import { PROJECTS_FEATURE_FLAG } from '../featureFlag';
import { PROCESS_PROJECTS_TAB } from './processProjectsView';

interface ProcessProjectsTabProps {
  instanceId: string;
  /** A process admin sees the tab before the process has a project. */
  isAdmin: boolean;
}

const ProcessProjectsPanel = lazy(() =>
  import('./ProcessProjectsPanel').then((module) => ({
    default: module.ProcessProjectsPanel,
  })),
);

/**
 * The Projects tab of a decision process, with the number of its projects.
 * Renders nothing while it is hidden.
 */
export const ProcessProjectsTabTrigger = ({
  instanceId,
  isAdmin,
}: ProcessProjectsTabProps) => {
  const t = useTranslations('projects.processTab');
  const isEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);
  const isShown = useIsProcessProjectsTabShown({ instanceId, isAdmin });
  // Optional: a failed read leaves the tab without a number.
  const { data } = trpc.projects.listByProposals.useQuery(
    { processInstanceId: instanceId, proposalIds: [] },
    { enabled: isEnabled },
  );

  if (!isShown) {
    return null;
  }

  return (
    <DecisionResultsTabTrigger
      value={PROCESS_PROJECTS_TAB}
      count={data?.processProjectCount}
    >
      {t('tabLabel')}
    </DecisionResultsTabTrigger>
  );
};

/** The panel of the Projects tab. Renders nothing while the tab is hidden. */
export const ProcessProjectsTabPanel = ({
  instanceId,
  processName,
  isAdmin,
}: ProcessProjectsTabProps & {
  /** The process's name, which the phases editor names. */
  processName: string;
}) => {
  const utils = trpc.useUtils();
  const isShown = useIsProcessProjectsTabShown({ instanceId, isAdmin });

  if (!isShown) {
    return null;
  }

  return (
    <DecisionResultsTabPanel value={PROCESS_PROJECTS_TAB}>
      <APIErrorBoundary
        fallbacks={{
          default: ({ resetErrorBoundary }) => (
            <ProcessProjectsLoadError
              onRetry={() => {
                void utils.projects.list.reset();
                void utils.projects.getPhases.reset();
                resetErrorBoundary();
              }}
            />
          ),
        }}
      >
        <Suspense fallback={<ProcessProjectsSkeleton />}>
          <ProcessProjectsPanel
            instanceId={instanceId}
            processName={processName}
            isAdmin={isAdmin}
          />
        </Suspense>
      </APIErrorBoundary>
    </DecisionResultsTabPanel>
  );
};

// Everyone else sees the tab once the process has a project. A caller who may
// not read the process gets an error from the probe, so no tab.
const useIsProcessProjectsTabShown = ({
  instanceId,
  isAdmin,
}: ProcessProjectsTabProps) => {
  const isEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);
  const { data } = trpc.projects.list.useQuery(
    { limit: 1, processInstanceIds: [instanceId] },
    { enabled: isEnabled && !isAdmin, retry: false },
  );

  return isEnabled && (isAdmin || (data?.items.length ?? 0) > 0);
};

const ProcessProjectsLoadError = ({ onRetry }: { onRetry: () => void }) => {
  const t = useTranslations('projects.list');
  const tCommon = useTranslations();

  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 py-8 text-center"
    >
      <p className="text-muted-foreground">{t('loadError')}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        {tCommon('Try again')}
      </Button>
    </div>
  );
};

const ProcessProjectsSkeleton = () => (
  <div className="mx-auto flex w-full max-w-page flex-col gap-4">
    <Skeleton className="h-8 w-full max-w-96" />
    <Skeleton className="h-11 w-full" />
    {Array.from({ length: 3 }).map((_, index) => (
      <Skeleton key={index} className="h-14 w-full" />
    ))}
  </div>
);
