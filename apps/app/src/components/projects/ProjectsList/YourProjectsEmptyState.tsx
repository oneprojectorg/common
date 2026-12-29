import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/** Shown on "Your projects" when no organization of the person stewards a project. */
export const YourProjectsEmptyState = ({
  onSeeFollowing,
}: {
  onSeeFollowing: () => void;
}) => {
  const t = useTranslations('projects.list');

  return (
    <Empty className="pt-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuFolder aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h2 />}>{t('yoursEmptyTitle')}</EmptyTitle>
        <EmptyDescription>{t('yoursEmptyDescription')}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={onSeeFollowing}>
          {t('seeFollowingAction')}
        </Button>
      </EmptyContent>
    </Empty>
  );
};
