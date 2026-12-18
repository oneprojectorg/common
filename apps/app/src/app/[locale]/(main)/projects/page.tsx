import {
  HydrationBoundary,
  createServerUtils,
  dehydrate,
} from '@op/api/server';
import { Header1 } from '@op/sense/Header';
import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { ListPageLayout } from '@/components/layout/ListPageLayout';
import { ProjectsList } from '@/components/projects/ProjectsList';
import { projectsListInput } from '@/components/projects/ProjectsList/listInput';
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

const ProjectsListingPage = async () => {
  const [t, { utils, queryClient }] = await Promise.all([
    getTranslations('projects'),
    createServerUtils(),
  ]);

  await utils.projects.list.prefetchInfinite(projectsListInput);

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
