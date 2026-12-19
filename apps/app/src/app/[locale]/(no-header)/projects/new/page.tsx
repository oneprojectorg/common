import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { CreateProjectFlow } from '@/components/projects/CreateProjectWizard/CreateProjectFlow';
import { assertProjectsEnabled } from '@/components/projects/assertProjectsEnabled';
import { PROPOSAL_SOURCE_PARAMS } from '@/components/projects/paths';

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

const NewProjectPage = async ({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) => {
  const params = await searchParams;
  const processInstanceId = params[PROPOSAL_SOURCE_PARAMS.processInstanceId];
  const proposalId = params[PROPOSAL_SOURCE_PARAMS.proposalId];

  return (
    <CreateProjectFlow
      proposalSource={
        typeof processInstanceId === 'string' && typeof proposalId === 'string'
          ? { processInstanceId, proposalId }
          : undefined
      }
    />
  );
};

export default NewProjectPage;
