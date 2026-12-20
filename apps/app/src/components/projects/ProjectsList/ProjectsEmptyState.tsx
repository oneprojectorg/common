import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import type { ReactNode } from 'react';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/** Shown when no project exists. `action` renders under the text. */
export const ProjectsEmptyState = ({
  action,
  description,
}: {
  action?: ReactNode;
  /** Replaces the default description. */
  description?: ReactNode;
}) => {
  const t = useTranslations('projects.list');

  return (
    <Empty className="pt-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuFolder aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h2 />}>{t('emptyTitle')}</EmptyTitle>
        <EmptyDescription>
          {description ?? t('emptyDescription')}
        </EmptyDescription>
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
};
