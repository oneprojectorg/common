import { getUser } from '@/utils/getUser';
import { assertWalledGardenAccess } from '@/utils/walledGarden';
import type { ReactNode } from 'react';
import { LuArrowLeft } from 'react-icons/lu';

import { getTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { UserAvatarMenu } from '@/components/SiteHeader/UserAvatarMenu';

import { assertStaffViewer } from './assertStaffViewer';

export default async function InternalLayout({
  children,
}: {
  children: ReactNode;
}) {
  await assertWalledGardenAccess(await getUser());
  await assertStaffViewer();

  return (
    <>
      <InternalHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-8">
        {children}
      </main>
    </>
  );
}

const InternalHeader = async () => {
  const t = await getTranslations('commonDashboard');

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b bg-background px-4 md:px-6">
      <ButtonLink
        href="/"
        variant="link"
        aria-label={t('backToAppLink')}
        className="px-0 max-md:size-11"
      >
        <LuArrowLeft className="size-4 rtl:-scale-x-100" />
        <span className="hidden md:inline">{t('backToAppLink')}</span>
      </ButtonLink>
      <UserAvatarMenu />
    </header>
  );
};
