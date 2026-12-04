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
import { cn } from '@op/sense/lib/utils';
import { useFormatter } from 'next-intl';
import { Suspense, useDeferredValue, useEffect, useId, useState } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

import { TimestampTooltip } from './TimestampTooltip';

export const PendingInvitesTable = ({
  searchQuery,
}: {
  searchQuery: string;
}) => {
  const t = useTranslations('admin');
  const headingId = useId();
  // Keeps the previous result on screen while the next search loads.
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const isStale = searchQuery !== deferredSearchQuery;
  // Lives outside Suspense so screen readers announce changes to it.
  const [statusMessage, setStatusMessage] = useState('');

  return (
    <section
      className={cn('mt-8', isStale && 'opacity-60')}
      aria-busy={isStale}
    >
      <p className="sr-only" role="status">
        {statusMessage}
      </p>
      <Header2 id={headingId} className="mb-4 text-title">
        {t('pendingInvitesTitle')}
      </Header2>
      <APIErrorBoundary
        resetKeys={[deferredSearchQuery]}
        fallbacks={{
          default: () => (
            <PendingInvitesLoadError onStatusMessageChange={setStatusMessage} />
          ),
        }}
      >
        <Suspense fallback={<Skeleton className="h-24 w-full" />}>
          <PendingInvitesTableSuspense
            searchQuery={deferredSearchQuery}
            headingId={headingId}
            onStatusMessageChange={setStatusMessage}
          />
        </Suspense>
      </APIErrorBoundary>
    </section>
  );
};

const PendingInvitesTableSuspense = ({
  searchQuery,
  headingId,
  onStatusMessageChange,
}: {
  searchQuery: string;
  headingId: string;
  onStatusMessageChange: (message: string) => void;
}) => {
  const t = useTranslations('admin');
  const tShared = useTranslations();
  const [{ items: invites, hasMore }] =
    trpc.platform.admin.listPendingInvites.useSuspenseQuery({
      query: searchQuery,
    });
  const truncatedHint = t('pendingInvitesTruncatedHint', {
    count: invites.length,
  });
  const statusMessage = hasMore
    ? truncatedHint
    : t('pendingInvitesCount', { count: invites.length });

  useEffect(() => {
    onStatusMessageChange(statusMessage);
  }, [statusMessage, onStatusMessageChange]);

  return (
    <>
      {invites.length === 0 ? (
        <p className="text-muted-foreground">{t('noPendingInvitesEmpty')}</p>
      ) : (
        <>
          <Table aria-labelledby={headingId}>
            <TableHeader>
              <TableRow>
                <TableHead>{tShared('Email')}</TableHead>
                <TableHead>{t('processColumn')}</TableHead>
                <TableHead>{tShared('Role')}</TableHead>
                <TableHead>{t('invitedColumn')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invites.map((invite) => (
                <PendingInviteRow key={invite.id} invite={invite} />
              ))}
            </TableBody>
          </Table>
          {hasMore ? (
            <p className="mt-4 text-muted-foreground">{truncatedHint}</p>
          ) : null}
        </>
      )}
    </>
  );
};

const PendingInvitesLoadError = ({
  onStatusMessageChange,
}: {
  onStatusMessageChange: (message: string) => void;
}) => {
  const t = useTranslations('admin');
  const message = t('pendingInvitesLoadError');

  useEffect(() => {
    onStatusMessageChange(message);
  }, [message, onStatusMessageChange]);

  return <p className="text-muted-foreground">{message}</p>;
};

const PendingInviteRow = ({ invite }: { invite: PendingInvite }) => {
  return (
    <TableRow>
      <TableCell>
        <bdi>{invite.email}</bdi>
      </TableCell>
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
