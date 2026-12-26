import { cn } from '@op/sense/lib/utils';
import Image from 'next/image';
import { Fragment, type ReactNode } from 'react';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProjectColumn } from './ProjectColumn';

interface ProjectHeroMetaItem {
  key: string;
  node: ReactNode;
}

/**
 * The cover band of the project page: the kind line, the name, the meta line
 * and the actions. With a cover photo the band shows it behind a scrim.
 */
export const ProjectHero = ({
  coverUrl,
  heading,
  meta,
  actions,
  isEditing = false,
}: {
  /** The public URL of the cover photo. Omit for the plain band. */
  coverUrl?: string;
  /** The h1 with the name, or the name field while the band is in edit mode. */
  heading: ReactNode;
  /** The parts of the meta line, in order. */
  meta: Array<ProjectHeroMetaItem>;
  /** The buttons at the end of the band. */
  actions: ReactNode;
  /** The band is in edit mode: on a phone its actions come first, above the name. */
  isEditing?: boolean;
}) => {
  const t = useTranslations('projects.page');

  return (
    <section
      className={cn(
        'relative isolate overflow-hidden border-b',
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
          {/* Darker at the bottom, where the text is: white text keeps at
              least 4.5:1 also over a white photo. */}
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-linear-to-b from-hero/40 to-hero/80"
          />
        </>
      ) : null}

      <ProjectColumn className="relative flex min-h-55 flex-col items-start gap-6 pt-8 pb-6 sm:flex-row sm:items-stretch sm:justify-between sm:pt-12 sm:pb-7">
        <div className="flex w-full min-w-0 grow flex-col justify-end gap-1.5 md:max-w-205">
          <p className="flex items-center gap-2 text-sm">
            <LuFolder aria-hidden className="size-4" />
            {t('kindLabel')}
          </p>
          {heading}
          {meta.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm">
              {meta.map((item, index) => (
                <Fragment key={item.key}>
                  {index > 0 ? (
                    <span aria-hidden className="opacity-70">
                      ·
                    </span>
                  ) : null}
                  {item.node}
                </Fragment>
              ))}
            </div>
          ) : null}
        </div>
        <div
          className={cn(
            'flex shrink-0 items-start gap-2 md:absolute md:end-6 md:top-6',
            isEditing && 'max-sm:order-first max-sm:self-end',
          )}
        >
          {actions}
        </div>
      </ProjectColumn>
    </section>
  );
};
