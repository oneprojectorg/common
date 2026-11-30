'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { DATE_TIME_UTC_FORMAT } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import { Header2 } from '@op/sense/Header';
import { Skeleton } from '@op/sense/Skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@op/sense/Table';
import { useFormatter } from 'next-intl';
import { Suspense } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

/** Pending invites to decision processes whose email matches the users search */
export const ProspectUsersTable = ({
  searchQuery,
}: {
  searchQuery: string;
}) => {
  const t = useTranslations();

  return (
    <section className="mt-8" aria-live="polite">
      <Header2 className="mb-4 text-title">
        {t('admin.pendingInvitesTitle')}
      </Header2>
      <APIErrorBoundary
        fallbacks={{
          default: () => (
            <p className="text-muted-foreground">
              {t('admin.pendingInvitesLoadError')}
            </p>
          ),
        }}
      >
        <Suspense fallback={<Skeleton className="h-24 w-full" />}>
          <ProspectUsersTableSuspense searchQuery={searchQuery} />
        </Suspense>
      </APIErrorBoundary>
    </section>
  );
};

const ProspectUsersTableSuspense = ({
  searchQuery,
}: {
  searchQuery: string;
}) => {
  const t = useTranslations();
  const format = useFormatter();
  const [{ items: invites }] =
    trpc.platform.admin.listProspectUsers.useSuspenseQuery({
      query: searchQuery,
    });

  if (invites.length === 0) {
    return (
      <p className="text-muted-foreground">{t('admin.noPendingInvites')}</p>
    );
  }

  return (
    <Table aria-label={t('admin.pendingInvitesTitle')}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Email')}</TableHead>
          <TableHead>{t('admin.processColumn')}</TableHead>
          <TableHead>{t('Role')}</TableHead>
          <TableHead>{t('admin.invitedColumn')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {invites.map((invite) => (
          <TableRow key={invite.id}>
            <TableCell>{invite.email}</TableCell>
            <TableCell>
              {invite.processInstance ? (
                <Link href={`/admin/decisions/${invite.processInstance.id}`}>
                  <bdi>{invite.processInstance.name}</bdi>
                </Link>
              ) : (
                '—'
              )}
            </TableCell>
            <TableCell className="text-muted-foreground">
              <bdi>{invite.accessRole.name}</bdi>
            </TableCell>
            <TableCell className="text-muted-foreground">
              {invite.createdAt
                ? format.dateTime(
                    new Date(invite.createdAt),
                    DATE_TIME_UTC_FORMAT,
                  )
                : '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
};
