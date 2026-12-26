import { getPublicUrl } from '@/utils';
import type { ListedProject } from '@op/api/encoders';
import { Header2 } from '@op/sense/Header';
import Image from 'next/image';
import { LuFolder } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { PROJECTS_PATH } from '../paths';
import { ProjectLastUpdated } from './ProjectLastUpdated';
import { ProjectStatusLabel } from './ProjectStatusLabel';
import { ProjectStewardsLine } from './ProjectStewardsLine';

/** One project in the directory. The whole card links to the project page. */
export const ProjectListItem = ({ project }: { project: ListedProject }) => {
  const t = useTranslations('projects.list');

  return (
    <li>
      <Link
        href={`${PROJECTS_PATH}/${project.slug}`}
        className="flex flex-col overflow-hidden rounded-lg border bg-card shadow-2xs outline-none hover:bg-muted hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-34.5 sm:flex-row sm:gap-6"
      >
        <ProjectCover headerImageName={project.headerImage?.name} />
        <div className="flex min-w-0 flex-1 flex-col justify-start gap-2 px-4 pt-4 pb-0 sm:px-0 sm:py-6">
          <Header2 className="text-title font-normal text-balance">
            {project.name}
          </Header2>
          <ProjectStewardsLine stewards={project.stewards} />
          {project.description ? (
            <p
              dir="auto"
              className="mt-1 truncate text-base ltr:text-left rtl:text-right"
            >
              {project.description}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col gap-1 px-4 pt-2 pb-4 text-sm text-muted-foreground sm:items-end sm:py-6 sm:ps-0 sm:pe-6 sm:text-end">
          <ProjectStatusLabel status={project.status} onHold={project.onHold} />
          <ProjectLastUpdated lastUpdatedAt={project.lastUpdatedAt} />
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
    <div className="relative flex min-h-30 shrink-0 items-center justify-center border-b bg-muted text-muted-foreground sm:w-51.5 sm:border-e sm:border-b-0">
      {coverUrl ? (
        <Image
          src={coverUrl}
          alt=""
          fill
          sizes="(min-width: 640px) 13rem, 100vw"
          className="object-cover"
        />
      ) : (
        <LuFolder className="size-6" aria-hidden />
      )}
    </div>
  );
};
