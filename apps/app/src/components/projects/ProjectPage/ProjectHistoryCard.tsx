import { Card, CardContent } from '@op/sense/Card';
import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ProjectSideSection } from './ProjectSideSection';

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
      <Card size="sm">
        <CardContent>
          <ul className="flex flex-col gap-3">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-col gap-0.5">
                <p className="text-sm font-strong">{row.title}</p>
                {row.detail ? (
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    {row.icon}
                    {row.detail}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </ProjectSideSection>
  );
};
