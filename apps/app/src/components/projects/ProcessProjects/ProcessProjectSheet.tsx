'use client';

import { getPublicUrl } from '@/utils';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@op/sense/Sheet';
import { Skeleton } from '@op/sense/Skeleton';
import Image from 'next/image';
import { Suspense } from 'react';
import { LuExternalLink, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';

import { ProjectLocationCard } from '../ProjectPage/ProjectLocationCard';
import { ProjectStatusLabel } from '../ProjectsList/ProjectStatusLabel';
import { ProjectStewardsLine } from '../ProjectsList/ProjectStewardsLine';
import { getProjectPath } from '../paths';

/**
 * A project in a side panel over the map, so the cards stay in reach. The
 * panel is not modal; Escape and the close button close it.
 */
export const ProcessProjectSheet = ({
  slug,
  onClose,
}: {
  /** The project to show. Null closes the panel. */
  slug: string | null;
  onClose: () => void;
}) => {
  const t = useTranslations('projects.processTab');

  return (
    <Sheet
      open={slug !== null}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          onClose();
        }
      }}
      modal={false}
      disablePointerDismissal
    >
      <SheetContent
        side="inline-end"
        showOverlay={false}
        showCloseButton={false}
        className="w-full gap-0 sm:max-w-150"
      >
        {slug ? (
          <APIErrorBoundary
            fallbacks={{
              default: () => (
                <>
                  <ProcessProjectSheetBar slug={slug} />
                  <SheetTitle className="sr-only">
                    {t('panelLoadError')}
                  </SheetTitle>
                  <p role="alert" className="p-6 text-muted-foreground">
                    {t('panelLoadError')}
                  </p>
                </>
              ),
            }}
          >
            <Suspense
              fallback={
                <div className="flex flex-col gap-4 p-6">
                  <Skeleton className="h-40 w-full" />
                  <Skeleton className="h-8 w-2/3" />
                </div>
              }
            >
              <ProcessProjectSheetBody slug={slug} />
            </Suspense>
          </APIErrorBoundary>
        ) : null}
      </SheetContent>
    </Sheet>
  );
};

/** Open full page, and close. */
const ProcessProjectSheetBar = ({ slug }: { slug: string }) => {
  const t = useTranslations('projects.processTab');
  const tCommon = useTranslations();

  return (
    <div className="flex h-13 shrink-0 items-center justify-between gap-2 border-b ps-4 pe-3">
      <ButtonLink variant="ghost" size="sm" href={getProjectPath(slug)}>
        <LuExternalLink aria-hidden />
        {t('openFullPageAction')}
      </ButtonLink>
      <SheetClose
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={tCommon('Close')}
          />
        }
      >
        <LuX aria-hidden />
      </SheetClose>
    </div>
  );
};

const ProcessProjectSheetBody = ({ slug }: { slug: string }) => {
  const [project] = trpc.projects.get.useSuspenseQuery({ slug });
  const coverUrl = getPublicUrl(project.headerImage?.name);

  return (
    <>
      <ProcessProjectSheetBar slug={slug} />
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-6 pb-12 max-sm:px-4">
        {coverUrl ? (
          <div className="relative -mx-6 h-40 shrink-0 bg-muted max-sm:-mx-4">
            <Image
              src={coverUrl}
              alt=""
              fill
              sizes="37.5rem"
              className="object-cover"
            />
          </div>
        ) : null}
        <div className="flex flex-col gap-2 pt-6">
          <SheetTitle className="text-display font-normal text-balance">
            <bdi>{project.name}</bdi>
          </SheetTitle>
          <SheetDescription
            render={<div />}
            className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground"
          >
            <ProjectStatusLabel
              status={project.status}
              onHold={project.onHold}
            />
          </SheetDescription>
          <ProjectStewardsLine stewards={project.stewards} />
        </div>
        {project.description ? (
          <p dir="auto" className="text-base whitespace-pre-line">
            {project.description}
          </p>
        ) : null}
        <ProjectLocationCard location={project.location} canEdit={false} />
      </div>
    </>
  );
};
