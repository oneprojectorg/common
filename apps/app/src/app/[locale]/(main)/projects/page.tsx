import { Header1 } from '@op/sense/Header';
import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { ListPageLayout } from '@/components/layout/ListPageLayout';
import { ProjectsList } from '@/components/projects/ProjectsList';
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
  const t = await getTranslations('projects');

  return (
    <ListPageLayout>
      <div className="flex flex-col gap-2">
        <Header1 className="text-headline">{t('pageTitle')}</Header1>
        <p className="text-muted-foreground">{t('pageSubtitle')}</p>
      </div>
      <ProjectsList />
    </ListPageLayout>
  );
};

export default ProjectsListingPage;
