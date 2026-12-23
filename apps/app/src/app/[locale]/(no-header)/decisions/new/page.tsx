import { getUser } from '@/utils/getUser';
import { assertWalledGardenAccess } from '@/utils/walledGarden';
import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { CreateProcessFlow } from '@/components/decisions/CreateProcessWizard';
import {
  SKIP_INTRO_START,
  parseWizardType,
} from '@/components/decisions/CreateProcessWizard/entry';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({
    locale,
    namespace: 'decisions.createWizard',
  });

  return { title: t('pageTitle') };
}

const NewDecisionProcessPage = async ({
  searchParams,
}: {
  searchParams: Promise<{
    start?: string | string[];
    type?: string | string[];
  }>;
}) => {
  // (no-header) hosts public decision pages too, so the closed-network gate
  // sits on this page rather than in the layout. `decision.createInstance`
  // admits only the closed network.
  await assertWalledGardenAccess(await getUser());

  const { start, type } = await searchParams;

  return (
    <CreateProcessFlow
      skipIntro={start === SKIP_INTRO_START}
      linkedType={parseWizardType(type)}
    />
  );
};

export default NewDecisionProcessPage;
