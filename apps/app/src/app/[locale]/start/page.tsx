import { getUser } from '@/utils/getUser';
import { getOnboardedExit } from '@/utils/onboarding';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getTranslations } from '@/lib/i18n';

import { OnboardingFlow } from '@/components/Onboarding';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ namespace: 'shell', locale });
  return { title: t('getStartedTitle') };
}

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string | string[] }>;
}) {
  // Resolve membership server-side so OnboardingFlow branches synchronously.
  const [user, params] = await Promise.all([getUser(), searchParams]);
  const exit = getOnboardedExit(
    user,
    typeof params.redirect === 'string' ? params.redirect : null,
  );
  if (exit) {
    redirect(exit);
  }

  return (
    <div className="flex flex-1 flex-col items-center">
      <OnboardingFlow isNetworkMember={user?.isNetworkMember ?? false} />
    </div>
  );
}
