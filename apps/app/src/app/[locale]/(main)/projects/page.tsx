import {
  HydrationBoundary,
  createServerUtils,
  dehydrate,
} from '@op/api/server';
import { Header1 } from '@op/sense/Header';
import type { Metadata } from 'next';
import type { SearchParams } from 'nuqs/server';

import { getTranslations } from '@/lib/i18n';

import { ListPageLayout } from '@/components/layout/ListPageLayout';
import { ProjectsList } from '@/components/projects/ProjectsList';
import {
  ARCHIVED_PROJECTS_PROBE_INPUT,
  getProjectsListInput,
  loadProjectsSearchParams,
} from '@/components/projects/ProjectsList/listInput';
import { assertProjectsEnabled } from '@/components/projects/assertProjectsEnabled';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  await assertProjectsEnabled();
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'projects' });
  return { title: t('pageTitle') };
}

const ProjectsListingPage = async ({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) => {
  const [t, { tab, status }, { utils, queryClient }] = await Promise.all([
    getTranslations('projects'),
    loadProjectsSearchParams(searchParams),
    createServerUtils(),
  ]);

  await Promise.all([
    utils.projects.list.prefetchInfinite(getProjectsListInput({ tab, status })),
    utils.projects.list.prefetch(ARCHIVED_PROJECTS_PROBE_INPUT),
  ]);

  return (
    <ListPageLayout className="max-w-196 px-6 sm:gap-5 sm:px-6 sm:pt-10">
      <div className="flex flex-col gap-2">
        <Header1>{t('pageTitle')}</Header1>
        <p className="max-w-prose text-muted-foreground">{t('pageSubtitle')}</p>
      </div>
      <HydrationBoundary state={dehydrate(queryClient)}>
        <ProjectsList />
      </HydrationBoundary>
    </ListPageLayout>
  );
};

export default ProjectsListingPage;
