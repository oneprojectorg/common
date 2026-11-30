'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { DATE_TIME_UTC_FORMAT } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import type { PendingInvite } from '@op/api/encoders';
import { useRelativeTime } from '@op/hooks';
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
import { Suspense, useDeferredValue, useId } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

import { TimestampTooltip } from './TimestampTooltip';

export const PendingInvitesTable = ({
  searchQuery,
}: {
  searchQuery: string;
}) => {
  const t = useTranslations();
  const headingId = useId();
  // Keeps the previous result, and its status region, mounted while the next search loads.
  const deferredSearchQuery = useDeferredValue(searchQuery);

  return (
    <section className="mt-8">
      <Header2 id={headingId} className="mb-4 text-title">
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
          <PendingInvitesTableSuspense
            searchQuery={deferredSearchQuery}
            headingId={headingId}
          />
        </Suspense>
      </APIErrorBoundary>
    </section>
  );
};

const PendingInvitesTableSuspense = ({
  searchQuery,
  headingId,
}: {
  searchQuery: string;
  headingId: string;
}) => {
  const t = useTranslations();
  const [{ items: invites, hasMore }] =
    trpc.platform.admin.listPendingInvites.useSuspenseQuery({
      query: searchQuery,
    });

  return (
    <>
      <p className="sr-only" role="status">
        {t('admin.pendingInvitesCount', { count: invites.length })}
      </p>
      {invites.length === 0 ? (
        <p className="text-muted-foreground">
          {t('admin.noPendingInvitesEmpty')}
        </p>
      ) : (
        <>
          <Table aria-labelledby={headingId}>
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
                <PendingInviteRow key={invite.id} invite={invite} />
              ))}
            </TableBody>
          </Table>
          {hasMore ? (
            <p className="mt-4 text-muted-foreground">
              {t('admin.pendingInvitesTruncatedHint', {
                count: invites.length,
              })}
            </p>
          ) : null}
        </>
      )}
    </>
  );
};

const PendingInviteRow = ({ invite }: { invite: PendingInvite }) => {
  return (
    <TableRow>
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
        {invite.createdAt ? <InvitedAt createdAt={invite.createdAt} /> : '—'}
      </TableCell>
    </TableRow>
  );
};

const InvitedAt = ({ createdAt }: { createdAt: string }) => {
  const format = useFormatter();
  const relativeCreatedAt = useRelativeTime(createdAt);

  return (
    <TimestampTooltip
      title={format.dateTime(new Date(createdAt), DATE_TIME_UTC_FORMAT)}
    >
      {relativeCreatedAt}
    </TimestampTooltip>
  );
};
