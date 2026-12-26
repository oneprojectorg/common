import { trpc } from '@op/api/client';
import { nextCursor } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { LuBookmark } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { getProjectsListInput } from './listInput';

/**
 * Shown on "Following" when the person follows no project. It offers "All
 * projects" only when a project exists.
 */
export const FollowingProjectsEmptyState = ({
  onBrowseAll,
}: {
  onBrowseAll: () => void;
}) => {
  const t = useTranslations('projects.list');
  // The same query as the "All projects" tab, so the two share one cache entry.
  const [{ pages }] = trpc.projects.list.useSuspenseInfiniteQuery(
    getProjectsListInput({ tab: 'all', status: null }),
    { getNextPageParam: nextCursor },
  );
  const hasAnyProject = pages.some((page) => page.items.length > 0);

  return (
    <Empty className="pt-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuBookmark aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h2 />}>{t('followingEmptyTitle')}</EmptyTitle>
        <EmptyDescription>{t('followingEmptyDescription')}</EmptyDescription>
      </EmptyHeader>
      {hasAnyProject ? (
        <EmptyContent>
          <Button variant="outline" onClick={onBrowseAll}>
            {t('browseAllProjectsAction')}
          </Button>
        </EmptyContent>
      ) : null}
    </Empty>
  );
};
