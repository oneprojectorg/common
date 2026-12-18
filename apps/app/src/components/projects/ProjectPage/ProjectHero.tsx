import { getPublicUrl } from '@/utils';
import type { ProjectWithAccess } from '@op/api/encoders';
import { Header1 } from '@op/sense/Header';
import { cn } from '@op/sense/lib/utils';
import Image from 'next/image';
import { Fragment, type ReactNode } from 'react';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProfileColumn } from '@/components/Profile/ProfileContent';

interface ProjectHeroMetaItem {
  key: string;
  node: ReactNode;
}

/**
 * The cover band of the project page: the kind line, the name, the meta line
 * and the actions. With a cover photo the band shows it behind a scrim.
 */
export const ProjectHero = ({
  project,
  meta,
  actions,
}: {
  project: ProjectWithAccess;
  /** The parts of the meta line, in order. */
  meta: Array<ProjectHeroMetaItem>;
  /** The buttons at the end of the band. */
  actions: ReactNode;
}) => {
  const t = useTranslations('projects.page');
  const coverUrl = getPublicUrl(project.headerImage?.name);

  return (
    <section
      className={cn(
        'relative isolate overflow-hidden',
        coverUrl ? 'bg-hero text-hero-foreground' : 'bg-muted text-foreground',
      )}
    >
      {coverUrl ? (
        <>
          <Image
            src={coverUrl}
            alt=""
            fill
            priority
            sizes="100vw"
            className="-z-10 object-cover"
          />
          <div aria-hidden className="absolute inset-0 -z-10 bg-hero/50" />
        </>
      ) : null}

      <ProfileColumn className="flex flex-col gap-4 py-8 md:flex-row md:items-end md:justify-between md:py-12">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="flex items-center gap-1.5 text-sm">
            <LuFolder aria-hidden className="size-4" />
            {t('kindLabel')}
          </p>
          <Header1 className="text-headline">{project.name}</Header1>
          {meta.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {meta.map((item, index) => (
                <Fragment key={item.key}>
                  {index > 0 ? <span aria-hidden>·</span> : null}
                  {item.node}
                </Fragment>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      </ProfileColumn>
    </section>
  );
};
