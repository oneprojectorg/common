'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { PAGE_LIMIT } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';
import { Suspense } from 'react';
import { LuUserPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProcessAdminsPanel } from './ProcessAdminsPanel';
import { findAdminRole } from './processAdminActions';

export function ProcessAdminsDialog({ profileId }: { profileId: string }) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="link" />}>
        <LuUserPlus className="size-4" aria-hidden />
        <AdminsActionLabel profileId={profileId} />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            <AdminsActionLabel profileId={profileId} />
          </DialogTitle>
          <DialogDescription>{t('manageAdminsDescription')}</DialogDescription>
        </DialogHeader>
        <div className="px-6 py-4">
          <ProcessAdminsPanel profileId={profileId} />
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            {tShared('Done')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AdminsActionLabel({ profileId }: { profileId: string }) {
  const t = useTranslations('decisions.processAdmin');
  const manage = t('manageAdminsAction');

  return (
    <APIErrorBoundary fallbacks={{ default: () => manage }}>
      <Suspense
        fallback={
          // Holds the common label's width without flashing the wrong words.
          <span className="invisible">{t('addAdminAction')}</span>
        }
      >
        <AdminsActionLabelSuspense profileId={profileId} />
      </Suspense>
    </APIErrorBoundary>
  );
}

function AdminsActionLabelSuspense({ profileId }: { profileId: string }) {
  const t = useTranslations('decisions.processAdmin');
  const [roles] = trpc.profile.listRoles.useSuspenseQuery({
    profileId,
    zoneName: 'decisions',
  });
  const adminRole = findAdminRole(roles.items);

  if (!adminRole) {
    return t('manageAdminsAction');
  }

  return <AdminCountLabel profileId={profileId} roleId={adminRole.id} />;
}

function AdminCountLabel({
  profileId,
  roleId,
}: {
  profileId: string;
  roleId: string;
}) {
  const t = useTranslations('decisions.processAdmin');
  // The panel's own queries, so the label follows its adds, invites and removals.
  const [[{ items: admins }, invites]] = trpc.useSuspenseQueries((t) => [
    t.profile.listUsers({ profileId, roleId, limit: PAGE_LIMIT.max }),
    t.profile.listProfileInvites({ profileId }),
  ]);
  const adminInviteCount = invites.items.filter(
    (invite) => invite.accessRoleId === roleId,
  ).length;

  return admins.length + adminInviteCount > 1
    ? t('manageAdminsAction')
    : t('addAdminAction');
}
