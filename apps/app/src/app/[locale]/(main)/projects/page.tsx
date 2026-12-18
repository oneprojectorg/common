import { Header1 } from '@op/sense/Header';
import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { ListPageLayout } from '@/components/layout/ListPageLayout';
import { assertProjectsEnabled } from '@/components/projects/assertProjectsEnabled';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  await assertProjectsEnabled();
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'projects' });
  return { title: t('projectsNavTitle') };
}

const ProjectsListingPage = async () => {
  const t = await getTranslations('projects');

  return (
    <ListPageLayout>
      <div className="flex flex-col gap-2">
        <Header1 className="text-headline">{t('projectsPageTitle')}</Header1>
        <p className="text-muted-foreground">{t('projectsPageSubtitle')}</p>
      </div>
    </ListPageLayout>
  );
};

export default ProjectsListingPage;
