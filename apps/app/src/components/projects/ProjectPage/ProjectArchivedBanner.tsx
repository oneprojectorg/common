import { getProfilePath } from '@/utils/getProfilePath';
import type { ProjectWithAccess } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import { Fragment, type ReactNode } from 'react';
import { LuArchive } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { useProjectDates } from '../projectDates';
import { ProjectColumn } from './ProjectColumn';
import { useRestoreProject } from './useRestoreProject';

type ProjectArchive = NonNullable<ProjectWithAccess['archive']>;

/**
 * The band above the cover of an archived project: who archived it, when, and
 * why. A viewer who can archive also gets Restore.
 */
export const ProjectArchivedBanner = ({
  project,
  archive,
}: {
  project: ProjectWithAccess;
  archive: ProjectArchive;
}) => {
  const t = useTranslations('projects.archive');
  const { formatDate } = useProjectDates();
  const date = formatDate(archive.archivedAt);
  const { archivedBy, note } = archive;

  const parts: Array<{ key: string; node: ReactNode }> = [
    {
      key: 'archived',
      node: (
        <span>
          {archivedBy
            ? t.rich('bannerArchivedBy', {
                date,
                actor: () => (
                  <Link
                    href={getProfilePath(archivedBy)}
                    className="text-foreground underline underline-offset-2 hover:text-foreground hover:decoration-2"
                  >
                    <bdi>{archivedBy.name}</bdi>
                  </Link>
                ),
              })
            : t('bannerArchived', { date })}
        </span>
      ),
    },
  ];

  if (note) {
    parts.push({
      key: 'note',
      node: (
        <em className="text-foreground italic">
          <bdi>{note}</bdi>
        </em>
      ),
    });
  }

  if (project.access.delete) {
    parts.push({
      key: 'restore',
      node: <ProjectRestoreLink project={project} />,
    });
  }

  return (
    <div className="border-b bg-destructive-muted">
      <ProjectColumn className="py-3 text-base">
        <p>
          <span
            aria-hidden
            className="me-2 inline-flex h-6 w-8 items-center justify-center align-top text-destructive"
          >
            <LuArchive className="size-5" />
          </span>
          <strong className="font-strong text-destructive">
            {t('bannerLabel')}
          </strong>
          {parts.map((part) => (
            <Fragment key={part.key}>
              <span aria-hidden className="mx-2 text-muted-foreground">
                ·
              </span>
              {part.node}
            </Fragment>
          ))}
        </p>
      </ProjectColumn>
    </div>
  );
};

const ProjectRestoreLink = ({ project }: { project: ProjectWithAccess }) => {
  const t = useTranslations('projects.edit');
  const { restore, isPending } = useRestoreProject(project);

  return (
    <Button
      variant="link"
      size="inline"
      aria-busy={isPending || undefined}
      onClick={restore}
      className="align-baseline text-base text-foreground underline underline-offset-2 hover:decoration-2"
    >
      {t('restoreAction')}
    </Button>
  );
};
