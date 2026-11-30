import { getUser } from '@/utils/getUser';
import { assertWalledGardenAccess } from '@/utils/walledGarden';
import type { ReactNode } from 'react';
import { LuArrowLeft } from 'react-icons/lu';

import { getTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';

import { assertStaffViewer } from './assertStaffViewer';

export default async function InternalLayout({
  children,
}: {
  children: ReactNode;
}) {
  await assertWalledGardenAccess(await getUser());
  await assertStaffViewer();
  const t = await getTranslations('commonDashboard');

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-8">
      <ButtonLink href="/" variant="link" className="self-start px-0">
        <LuArrowLeft className="size-4 rtl:-scale-x-100" />
        {t('backToAppLink')}
      </ButtonLink>
      {children}
    </main>
  );
}
