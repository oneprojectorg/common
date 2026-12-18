import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  ProjectSideRow,
  ProjectSideRowsCard,
  ProjectSideSection,
} from './ProjectSideSection';

interface ProjectHistoryRow {
  id: string;
  title: string;
  icon: ReactNode;
  /** The line under the title, for example the date. Omit for none. */
  detail?: string;
}

/** The History section: what happened to the project, newest first. */
export const ProjectHistoryCard = ({
  rows,
}: {
  rows: Array<ProjectHistoryRow>;
}) => {
  const t = useTranslations('projects.page');

  return (
    <ProjectSideSection title={t('historyHeading')}>
      <ProjectSideRowsCard>
        {rows.map((row) => (
          <ProjectSideRow key={row.id} className="flex flex-col gap-1">
            <p className="text-base">{row.title}</p>
            {row.detail ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                {row.icon}
                {row.detail}
              </p>
            ) : null}
          </ProjectSideRow>
        ))}
      </ProjectSideRowsCard>
    </ProjectSideSection>
  );
};
