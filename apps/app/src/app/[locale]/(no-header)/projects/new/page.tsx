import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { CreateProjectFlow } from '@/components/projects/CreateProjectWizard/CreateProjectFlow';
import { assertProjectsEnabled } from '@/components/projects/assertProjectsEnabled';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  await assertProjectsEnabled();

  const { locale } = await params;
  const t = await getTranslations({
    locale,
    namespace: 'projects.createWizard',
  });

  return { title: t('newProjectTitle') };
}

const NewProjectPage = () => <CreateProjectFlow />;

export default NewProjectPage;
