'use client';

import type { Project } from '@op/api/encoders';
import { LuClock, LuTriangleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useProjectDates } from '../projectDates';

/**
 * "Next update due {date}", or "Update overdue, was due {date}", with its
 * icon. Renders nothing for a project that owes no update.
 */
export const ProjectUpdateDueText = ({
  project,
}: {
  project: Pick<Project, 'nextUpdateDueOn' | 'isUpdateOverdue'>;
}) => {
  const t = useTranslations('projects.cadence');
  const { formatDay } = useProjectDates();

  if (!project.nextUpdateDueOn) {
    return null;
  }

  const date = formatDay(project.nextUpdateDueOn);

  return (
    <span
      className={
        project.isUpdateOverdue
          ? 'inline-flex items-center gap-1 text-destructive'
          : 'inline-flex items-center gap-1'
      }
    >
      {project.isUpdateOverdue ? (
        <LuTriangleAlert aria-hidden className="size-3.5 shrink-0" />
      ) : (
        <LuClock aria-hidden className="size-3.5 shrink-0" />
      )}
      {project.isUpdateOverdue
        ? t('updateOverdue', { date })
        : t('nextUpdateDue', { date })}
    </span>
  );
};
