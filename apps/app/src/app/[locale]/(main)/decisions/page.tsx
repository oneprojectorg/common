import { Header1 } from '@op/sense/Header';
import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { AllDecisions } from '@/components/decisions/AllDecisions';
import { CreateDecisionButton } from '@/components/decisions/CreateDecisionButton';
import { ListPageLayout } from '@/components/layout/ListPageLayout';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('decisions.decisionsLabel') };
}

const DecisionsListingPage = async () => {
  const t = await getTranslations();

  return (
    <ListPageLayout>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <Header1 className="text-headline">
            {t('shell.decisionsPageTitle')}
          </Header1>
          <p className="text-muted-foreground">
            {t('shell.decisionsPageSubtitle')}
          </p>
        </div>
        <CreateDecisionButton />
      </div>
      <AllDecisions />
    </ListPageLayout>
  );
};

export default DecisionsListingPage;
