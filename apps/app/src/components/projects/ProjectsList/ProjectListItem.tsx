import { getPublicUrl } from '@/utils';
import type { Project } from '@op/api/encoders';
import { Header2 } from '@op/sense/Header';
import Image from 'next/image';
import { LuFolder } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { PROJECTS_PATH } from '../paths';
import { ProjectLastUpdated } from './ProjectLastUpdated';
import { ProjectStatus } from './ProjectStatus';
import { ProjectStewardsLine } from './ProjectStewardsLine';

/** One project in the directory. The whole card links to the project page. */
export const ProjectListItem = ({ project }: { project: Project }) => {
  const t = useTranslations('projects.list');

  return (
    <li>
      <Link
        href={`${PROJECTS_PATH}/${project.slug}`}
        className="flex flex-col gap-4 rounded-lg border p-4 hover:bg-muted hover:no-underline sm:flex-row sm:items-center"
      >
        <ProjectCover headerImageName={project.headerImage?.name} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Header2 className="text-title font-normal">{project.name}</Header2>
          <ProjectStewardsLine stewards={[]} />
          {project.description ? (
            <p
              dir="auto"
              className="truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
            >
              {project.description}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col gap-1 text-sm text-muted-foreground sm:items-end sm:text-end">
          <ProjectStatus label={t('notStartedStatus')} kind="notStarted" />
          <ProjectLastUpdated />
          {project.processInstanceId === null ? (
            <p>{t('notFromDecisionProcess')}</p>
          ) : null}
        </div>
      </Link>
    </li>
  );
};

const ProjectCover = ({ headerImageName }: { headerImageName?: string }) => {
  const coverUrl = getPublicUrl(headerImageName);

  return (
    <div className="relative flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground sm:aspect-auto sm:h-20 sm:w-28">
      {coverUrl ? (
        <Image
          src={coverUrl}
          alt=""
          fill
          sizes="(min-width: 640px) 7rem, 100vw"
          className="object-cover"
        />
      ) : (
        <LuFolder className="size-6" aria-hidden />
      )}
    </div>
  );
};
