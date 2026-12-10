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
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense } from 'react';
import { LuUserPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProcessAdminsPanel } from './ProcessAdminsPanel';
import { findAdminRole } from './processAdminActions';

export function ProcessAdminsDialog({ profileId }: { profileId: string }) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <APIErrorBoundary
      fallbacks={{
        default: () => (
          <AdminsDialog profileId={profileId} label={t('manageAdminsAction')} />
        ),
      }}
    >
      <Suspense fallback={<Skeleton aria-hidden className="h-5 w-28" />}>
        <AdminsDialogSuspense profileId={profileId} />
      </Suspense>
    </APIErrorBoundary>
  );
}

function AdminsDialog({
  profileId,
  label,
}: {
  profileId: string;
  label: string;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="link" />}>
        <LuUserPlus className="size-4" aria-hidden />
        {label}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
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

function AdminsDialogSuspense({ profileId }: { profileId: string }) {
  const t = useTranslations('decisions.processAdmin');
  const [roles] = trpc.profile.listRoles.useSuspenseQuery({
    profileId,
    zoneName: 'decisions',
  });
  const adminRole = findAdminRole(roles.items);

  if (!adminRole) {
    return (
      <AdminsDialog profileId={profileId} label={t('manageAdminsAction')} />
    );
  }

  return <AdminCountDialog profileId={profileId} roleId={adminRole.id} />;
}

function AdminCountDialog({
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

  return (
    <AdminsDialog
      profileId={profileId}
      label={
        admins.length + adminInviteCount > 1
          ? t('manageAdminsAction')
          : t('addAdminAction')
      }
    />
  );
}
