'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import type { DecisionPhase, PhaseInvitee } from '@op/api/encoders';
import { useInfiniteScroll, useRelativeTime } from '@op/hooks';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@op/sense/Card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { EmptyDescription, EmptyHeader, EmptyTitle } from '@op/sense/Empty';
import { ProfileItem } from '@op/sense/ProfileItem';
import { Skeleton } from '@op/sense/Skeleton';
import { StatusBadge } from '@op/sense/StatusBadge';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import {
  type ReactNode,
  type RefObject,
  Suspense,
  useDeferredValue,
  useId,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  LuEllipsisVertical,
  LuInfo,
  LuLink,
  LuUserPlus,
  LuUsers,
} from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProfileAvatar } from '@/components/ProfileAvatar';

import {
  FOCUSABLE_DISABLED_CLASS,
  PhaseCopyInviteesDialog,
  PhaseInviteDialog,
} from './PhaseInviteDialogs';
import type { AdminPhaseKind } from './adminPhaseKind';
import {
  INVITEE_STATUSES,
  type PhaseInviteOnlyState,
  isOnInviteList,
  usePhaseInviteeWrites,
  usePhaseInvitees,
} from './usePhaseInvitees';

interface InviteeListProps {
  /** The phase's row id. */
  phaseId: string;
  isDraft: boolean;
  inviteButtonRef: RefObject<HTMLButtonElement | null>;
  /** Says what changed on the list, for a screen reader. */
  onStatus: (status: ReactNode) => void;
}

export function PhasePeopleCard({
  kind,
  isDraft,
  phase,
  inviteOnly,
  otherPhases,
  disabled,
}: {
  kind: AdminPhaseKind;
  isDraft: boolean;
  phase: DecisionPhase;
  inviteOnly: PhaseInviteOnlyState;
  otherPhases: DecisionPhase[];
  disabled: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');
  const bodyRef = useRef<HTMLDivElement>(null);
  const inviteButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  // The id changes with every status, so the same words twice in a row are announced twice.
  const [status, setStatus] = useState<{ id: number; content: ReactNode }>();
  const announce = (content: ReactNode) =>
    setStatus((last) => ({ id: (last?.id ?? 0) + 1, content }));
  // Only a saved phase is invite only, so an invite-only phase always has a row to list.
  const phaseRowId = inviteOnly.isInviteOnly ? phase.id : null;
  const makeInviteOnly = () => {
    flushSync(() => inviteOnly.setInviteOnly(true));
    bodyRef.current?.focus();
  };

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle id={titleId}>{t(`phasePeopleTab${kind}`)}</CardTitle>
        <CardDescription>{t(`phasePeopleDescription${kind}`)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div
          ref={bodyRef}
          tabIndex={-1}
          role="group"
          aria-labelledby={titleId}
          className="rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {phaseRowId ? (
            <APIErrorBoundary
              fallbacks={{
                default: () => (
                  <p role="alert" className="text-muted-foreground">
                    {t('inviteesLoadError')}
                  </p>
                ),
              }}
            >
              <Suspense
                fallback={
                  <div className="flex flex-col gap-3" aria-hidden>
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                }
              >
                <PhaseInviteeListSuspense
                  kind={kind}
                  phaseId={phaseRowId}
                  isDraft={isDraft}
                  disabled={disabled}
                  otherPhases={otherPhases}
                  isInviteOnlySaving={inviteOnly.isSaving}
                  inviteButtonRef={inviteButtonRef}
                  onStatus={announce}
                />
              </Suspense>
            </APIErrorBoundary>
          ) : (
            <Alert
              variant="info"
              role="note"
              className="has-data-[slot=alert-action]:pe-4"
            >
              <LuLink aria-hidden />
              <AlertTitle>{t('phaseOpenToAnyoneTitle')}</AlertTitle>
              {disabled ? null : (
                <>
                  <AlertDescription>
                    {t('phaseOpenToAnyoneDescription')}
                  </AlertDescription>
                  <AlertAction className="static col-start-2 -ms-3 mt-1 translate-y-0 justify-self-start md:col-start-3 md:row-span-2 md:row-start-1 md:ms-2 md:mt-0 md:self-center">
                    <Button variant="link" size="sm" onClick={makeInviteOnly}>
                      {t('phaseMakeInviteOnlyAction')}
                    </Button>
                  </AlertAction>
                </>
              )}
            </Alert>
          )}
        </div>
        <p aria-live="polite" className="sr-only">
          {status ? <span key={status.id}>{status.content}</span> : null}
        </p>
      </CardContent>
    </Card>
  );
}

function PhaseInviteeListSuspense({
  kind,
  phaseId,
  isDraft,
  disabled,
  otherPhases,
  isInviteOnlySaving,
  inviteButtonRef,
  onStatus,
}: InviteeListProps & {
  kind: AdminPhaseKind;
  disabled: boolean;
  otherPhases: DecisionPhase[];
  /** The invite-only switch is not confirmed yet, so nobody is added until it is. */
  isInviteOnlySaving: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const [filter, setFilter] = useState<InviteeFilter>('all');
  // Deferred, so the rows of the last filter stay in place while the next page loads.
  const listedFilter = useDeferredValue(filter);
  // A draft has nobody invited or joined yet, so it has nothing to filter by.
  const listedStatus =
    isDraft || listedFilter === 'all' ? undefined : listedFilter;
  const {
    people,
    loadedEmails,
    counts,
    pagination,
    invite,
    copyFrom,
    isCopying,
  } = usePhaseInvitees(phaseId, listedStatus);
  // A failed page is asked for again by the admin, not by the list staying in view.
  const { ref: scrollTriggerRef, shouldShowTrigger } = useInfiniteScroll(
    pagination.fetchNextPage,
    { ...pagination, enabled: !pagination.isError },
  );
  // A save sends every waiting invite, and the pill of this filter goes with them.
  if (filter === 'added' && counts.added === 0) {
    setFilter('all');
  }
  const [dialog, setDialog] = useState<'invite' | 'copy' | null>(null);
  // The rows and the counts are read apart, so one can be ahead of the other for a moment.
  const isEmpty = counts.total === 0 && people.length === 0;
  const hasNoMatch =
    people.length === 0 &&
    !pagination.hasNextPage &&
    (listedStatus ? counts[listedStatus] : counts.total) === 0;
  const draftSuffix = isDraft ? 'Draft' : '';
  // Nobody waits for an invite most of the time, so that filter shows only when someone does.
  const shownFilters = INVITEE_FILTERS.filter(
    (value) => value !== 'added' || counts.added > 0,
  );
  const actionLabel = t('phaseAddPeopleAction', { kind });
  const sources = otherPhases.flatMap((phase) =>
    phase.id !== null && phase.inviteOnly !== false
      ? [{ id: phase.id, name: phase.name || phase.phaseId }]
      : [],
  );

  return (
    <div className="flex flex-col gap-3">
      {isDraft && !isEmpty ? (
        <Alert variant="info" role="note" className="max-w-2xl">
          <LuInfo aria-hidden />
          <AlertTitle>{t('phaseInvitesSendAtLaunchTitle')}</AlertTitle>
          <AlertDescription>
            {t('phaseInvitesSendAtLaunchDescription')}
          </AlertDescription>
        </Alert>
      ) : null}
      {!isDraft && counts.added > 0 ? (
        <Alert variant="info" role="note" className="max-w-2xl">
          <LuInfo aria-hidden />
          <AlertTitle>{t('phaseInvitesSendOnUpdateTitle')}</AlertTitle>
          <AlertDescription>
            {t('phaseInvitesSendOnUpdateDescription', { count: counts.added })}
          </AlertDescription>
        </Alert>
      ) : null}
      {isDraft || isEmpty ? null : (
        <div
          role="group"
          aria-label={t('inviteeFilterLabel')}
          className="flex flex-wrap items-center gap-2"
        >
          {shownFilters.map((value) => {
            const isPressed = filter === value;
            return (
              <Button
                key={value}
                variant={isPressed ? 'default' : 'outline'}
                size="sm"
                aria-pressed={isPressed}
                className="rounded-full"
                onClick={() => setFilter(value)}
              >
                {t(`inviteeFilter.${value}`)}{' '}
                <span
                  className={cn(
                    'ms-1.5',
                    !isPressed && 'text-muted-foreground',
                  )}
                >
                  {value === 'all' ? counts.total : counts[value]}
                </span>
              </Button>
            );
          })}
          {/* A changed count is not announced from inside a button. */}
          <p aria-live="polite" className="sr-only">
            {shownFilters.map((value) => (
              <span key={value}>
                {t(`inviteeFilter.${value}`)}{' '}
                {value === 'all' ? counts.total : counts[value]}{' '}
              </span>
            ))}
          </p>
        </div>
      )}
      {/* The same element with or without people, so the invite button keeps the focus a removal gave it. */}
      <div
        className={cn(
          'flex flex-col',
          isEmpty
            ? 'max-w-2xl items-center gap-4 rounded-lg border bg-background p-10 text-center'
            : 'gap-3',
        )}
      >
        {isEmpty ? (
          <EmptyHeader className="gap-1">
            <EmptyTitle className="font-sans text-base font-strong">
              {t('phaseNoInvitees', { kind })}
            </EmptyTitle>
            <EmptyDescription>
              {t(`phaseNoInvitees${draftSuffix}Description`)}
            </EmptyDescription>
          </EmptyHeader>
        ) : (
          <div
            className="rounded-lg border bg-background"
            aria-busy={filter !== listedFilter}
          >
            {hasNoMatch ? (
              <EmptyHeader
                className="mx-auto gap-1 p-8 text-center"
                aria-live="polite"
              >
                <EmptyTitle className="font-sans text-base font-strong">
                  {t('phaseNoInviteesMatch')}
                </EmptyTitle>
                <EmptyDescription>
                  {t('phaseNoInviteesMatchDescription')}
                </EmptyDescription>
              </EmptyHeader>
            ) : (
              <ul className="flex flex-col">
                {people.map((person) => (
                  <InviteeRow
                    key={person.email}
                    phaseId={phaseId}
                    isDraft={isDraft}
                    invitee={person}
                    disabled={disabled}
                    inviteButtonRef={inviteButtonRef}
                    onStatus={onStatus}
                  />
                ))}
              </ul>
            )}
            {shouldShowTrigger ? (
              <div ref={scrollTriggerRef} className="border-t">
                {pagination.isFetchingNextPage ? (
                  <div className="flex items-center gap-3 px-4 py-3">
                    <Skeleton className="size-8 shrink-0 rounded-full" />
                    <Skeleton className="h-8 w-full" />
                  </div>
                ) : null}
                <span aria-live="polite" className="sr-only">
                  {pagination.isFetchingNextPage
                    ? t('inviteesLoadingMore')
                    : null}
                </span>
              </div>
            ) : null}
            {pagination.isError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-2 border-t px-4 py-3 text-muted-foreground"
              >
                {t('inviteesLoadMoreError')}
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => void pagination.fetchNextPage()}
                >
                  {tShared('Try again')}
                </Button>
              </div>
            ) : null}
          </div>
        )}
        {disabled ? null : (
          <div
            className={cn(
              'flex items-center gap-3',
              isEmpty ? 'flex-col' : 'flex-wrap',
            )}
          >
            <Button
              ref={inviteButtonRef}
              variant={isEmpty ? 'default' : 'outline'}
              className={FOCUSABLE_DISABLED_CLASS}
              disabled={isInviteOnlySaving}
              // Not natively disabled: a removal that ends during the save moves focus here.
              focusableWhenDisabled
              onClick={() => setDialog('invite')}
            >
              <LuUserPlus className="size-4" aria-hidden />
              {actionLabel}
            </Button>
            {sources.length > 0 ? (
              <Button
                variant="link"
                className={FOCUSABLE_DISABLED_CLASS}
                disabled={isInviteOnlySaving}
                focusableWhenDisabled
                onClick={() => setDialog('copy')}
              >
                <LuUsers className="size-4" aria-hidden />
                {t('phaseCopyInviteesAction')}
              </Button>
            ) : null}
            <PhaseInviteDialog
              open={dialog === 'invite'}
              onOpenChange={(open) => setDialog(open ? 'invite' : null)}
              title={actionLabel}
              kind={kind}
              isDraft={isDraft}
              takenEmails={loadedEmails}
              onInvite={invite}
            />
            <PhaseCopyInviteesDialog
              open={dialog === 'copy'}
              onOpenChange={(open) => setDialog(open ? 'copy' : null)}
              sources={sources}
              isCopying={isCopying}
              onCopy={(source) =>
                copyFrom({
                  sourcePhaseId: source.id,
                  onSuccess: ({ addedCount }) => {
                    // The admin may have closed this dialog and opened the other one since.
                    setDialog((current) =>
                      current === 'copy' ? null : current,
                    );
                    onStatus(
                      t.rich('inviteesCopiedStatus', {
                        count: addedCount,
                        phaseName: source.name,
                        bdi,
                      }),
                    );
                  },
                })
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}

type InviteeFilter = (typeof INVITEE_FILTERS)[number];

const INVITEE_FILTERS = ['all', ...INVITEE_STATUSES] as const;

const STATUS_BADGE_VARIANT = {
  added: 'inactive',
  invited: 'inactive',
  joined: 'in-progress',
} as const satisfies Record<PhaseInvitee['status'], string>;

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

function InviteeRow({
  phaseId,
  isDraft,
  invitee,
  disabled,
  inviteButtonRef,
  onStatus,
}: InviteeListProps & { invitee: PhaseInvitee; disabled: boolean }) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const since = useRelativeTime(invitee.at, { style: 'long' });
  const [isMenuOpen, setMenuOpen] = useState(false);
  const rowRef = useRef<HTMLLIElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const name = invitee.name || invitee.email;
  const status = {
    added: t('inviteeStatus.added'),
    invited: t(isDraft ? 'inviteeStatus.added' : 'inviteeStatus.invited'),
    joined: t('inviteeStatus.joined'),
  }[invitee.status];
  const { resend, isResending, remove, isRemoving } = usePhaseInviteeWrites({
    phaseId,
    email: invitee.email,
    // The toast shows it and announces it.
    onResent: () => toast.success(t.rich('inviteeResentStatus', { name, bdi })),
    onRemoved: () => {
      onStatus(t.rich('inviteeRemovedStatus', { name, bdi }));
      const focused = document.activeElement;
      // Focus inside the row moves to the invite button before the row leaves, and so does focus
      // that a channel refresh already took along with the row. The menu is in a portal and keeps
      // focus on its item until it has closed; it then gives focus to the row's trigger, unless
      // focus has already left it.
      if (
        rowRef.current?.contains(focused) ||
        menuRef.current?.contains(focused) ||
        !focused ||
        focused === document.body ||
        !focused.isConnected
      ) {
        inviteButtonRef.current?.focus();
      }
    },
  });

  return (
    <li
      ref={rowRef}
      className="flex items-center gap-3 px-4 py-3 not-last:border-b"
      aria-busy={isRemoving}
    >
      <ProfileItem
        className="min-w-0 flex-1"
        avatar={
          <ProfileAvatar
            profile={{ ...invitee.profile, name, email: invitee.email }}
            withLink={false}
            alt=""
            className="size-8 shrink-0"
          />
        }
        title={name}
        titleClassName="font-normal"
        description={t('inviteeStatusSince', { status, since })}
      />
      <StatusBadge variant={STATUS_BADGE_VARIANT[invitee.status]} icon={false}>
        {status}
      </StatusBadge>
      {disabled ? null : !isOnInviteList(invitee) ? (
        <span className="size-8 shrink-0" aria-hidden />
      ) : (
        <DropdownMenu
          open={isMenuOpen}
          onOpenChange={(open) => setMenuOpen(open && !isRemoving)}
        >
          <DropdownMenuTrigger
            render={
              // Not natively disabled: a failed removal must find focus still on the trigger.
              <Button
                variant="ghost"
                size="icon-sm"
                aria-disabled={isRemoving}
                className={FOCUSABLE_DISABLED_CLASS}
                aria-label={t('inviteeActionsLabel', { name })}
              />
            }
          >
            <LuEllipsisVertical className="size-4" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            ref={menuRef}
            side="bottom"
            align="end"
            className="min-w-44"
          >
            {!isDraft && invitee.status === 'invited' ? (
              <DropdownMenuItem disabled={isResending} onClick={resend}>
                {t('resendInviteAction')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem variant="destructive" onClick={remove}>
              {tShared('Remove')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}
