import { getUser } from '@/utils/getUser';
import { assertWalledGardenAccess } from '@/utils/walledGarden';
import type { ReactNode } from 'react';

import { Link, getTranslations } from '@/lib/i18n';

import { CommonLogo } from '@/components/CommonLogo';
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
  const t = await getTranslations();

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b bg-background px-4 md:px-6">
      <Link href="/" aria-label={t('Home')}>
        <CommonLogo />
      </Link>
      <UserAvatarMenu />
    </header>
  );
};
