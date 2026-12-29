import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { LuList } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/** Shown when no project on the tab has the status of the filter. */
export const ProjectsNoMatchEmptyState = ({
  statusLabel,
  onClearFilter,
}: {
  statusLabel: string;
  onClearFilter: () => void;
}) => {
  const t = useTranslations('projects.list');

  return (
    <Empty className="pt-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuList aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h2 />}>{t('noMatchTitle')}</EmptyTitle>
        <EmptyDescription>
          {t('noMatchDescription', { status: statusLabel })}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={onClearFilter}>
          {t('clearFilterAction')}
        </Button>
      </EmptyContent>
    </Empty>
  );
};
