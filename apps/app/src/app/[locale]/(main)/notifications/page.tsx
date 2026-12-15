import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { NotificationsPage } from '@/components/Notifications/NotificationsPage';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'notifications' });
  return { title: t('pageTitle') };
}

const NotificationsRoute = () => <NotificationsPage />;

export default NotificationsRoute;
