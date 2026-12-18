import { getUser } from '@/utils/getUser';
import { assertWalledGardenAccess } from '@/utils/walledGarden';
import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { CreateProjectFlow } from '@/components/projects/CreateProjectWizard';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({
    locale,
    namespace: 'projects.createWizard',
  });

  return { title: t('newProjectTitle') };
}

const NewProjectPage = async () => {
  // (no-header) hosts public pages too, so the closed-network gate sits on
  // this page rather than in the layout.
  await assertWalledGardenAccess(await getUser());

  return <CreateProjectFlow />;
};

export default NewProjectPage;
