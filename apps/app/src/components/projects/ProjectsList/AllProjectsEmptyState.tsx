import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { PAGE_LIMIT } from '@op/common/client';
import { useFormatter, useNow } from 'next-intl';
import { type ReactNode, Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';

import { trackProcessProjectsSetupSelected } from '../HomeNeedsAction/homeNeedsActionAnalytics';
import { isSameProjectDay } from '../projectDates';
import { ProjectsEmptyState } from './ProjectsEmptyState';

/**
 * The empty "All projects" tab. On the day a process the caller may make
 * projects in selects proposals, it names that process and links to its
 * results; otherwise it is the plain empty state with `action`.
 */
export const AllProjectsEmptyState = ({ action }: { action: ReactNode }) => {
  const plainEmptyState = <ProjectsEmptyState action={action} />;

  return (
    <APIErrorBoundary fallbacks={{ default: () => plainEmptyState }}>
      <Suspense fallback={null}>
        <AllProjectsEmptyStateSuspense plainEmptyState={plainEmptyState} />
      </Suspense>
    </APIErrorBoundary>
  );
};

const AllProjectsEmptyStateSuspense = ({
  plainEmptyState,
}: {
  plainEmptyState: ReactNode;
}) => {
  const t = useTranslations('projects.list');
  const format = useFormatter();
  const now = useNow();
  const [processes] =
    trpc.projects.listProcessesWithUnconvertedProposals.useSuspenseQuery({
      limit: PAGE_LIMIT.sm,
    });

  // The list is newest selection first, so only the first one can be today's.
  const process = processes.items[0];
  if (
    !process?.selectedAt ||
    !isSameProjectDay({ date: new Date(process.selectedAt), day: now, format })
  ) {
    return plainEmptyState;
  }

  return (
    <ProjectsEmptyState
      description={t.rich('resultsDayEmptyDescription', {
        count: process.unconvertedProposalCount,
        process: process.name,
        bdi: (chunks) => <bdi>{chunks}</bdi>,
      })}
      action={
        <ButtonLink
          href={`/decisions/${process.slug}/current`}
          variant="outline"
          onClick={() =>
            trackProcessProjectsSetupSelected({
              processInstanceId: process.processInstanceId,
              unconvertedProposalCount: process.unconvertedProposalCount,
              source: 'projects_directory',
            })
          }
        >
          {t('seeResultsAction')}
        </ButtonLink>
      }
    />
  );
};
