import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@op/sense/Empty';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/**
 * The body of the Updates column. It shows the empty state until the updates
 * feed and its composer exist.
 * Its props are the slot for the updates PR, which adds the feed and the composer.
 */
export const ProjectUpdates = (_props: {
  /** The project's profile, which the updates feed reads. */
  profileId: string;
  /** Whether the viewer can post an update. */
  canPost: boolean;
}) => {
  const t = useTranslations('projects.page');

  return (
    <Empty className="border p-6">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuFolder aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h3 />} className="text-label">
          {t('updatesEmpty')}
        </EmptyTitle>
      </EmptyHeader>
    </Empty>
  );
};
