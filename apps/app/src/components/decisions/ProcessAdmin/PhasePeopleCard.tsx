'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import type { DecisionPhase, PhaseInvitee } from '@op/api/encoders';
import { useRelativeTime } from '@op/hooks';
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
import { Header2 } from '@op/sense/Header';
import { ProfileItem } from '@op/sense/ProfileItem';
import { Skeleton } from '@op/sense/Skeleton';
import { StatusBadge } from '@op/sense/StatusBadge';
import { toast } from '@op/sense/Toast';
import {
  type ReactNode,
  type RefObject,
  Suspense,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  LuEllipsisVertical,
  LuLink,
  LuUserPlus,
  LuUsers,
} from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProfileAvatar } from '@/components/ProfileAvatar';

import { AdminEmptyState } from './AdminEmptyState';
import {
  FOCUSABLE_DISABLED_CLASS,
  PhaseCopyInviteesDialog,
  PhaseInviteDialog,
} from './PhaseInviteDialogs';
import type { AdminPhaseKind } from './adminPhaseKind';
import {
  type PhaseInviteOnlyState,
  isOnInviteList,
  usePhaseInviteeList,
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
                  phaseId={phaseRowId}
                  isDraft={isDraft}
                  disabled={disabled}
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
        {phaseRowId && !disabled ? (
          // The list above reports a load failure; without the list there is nothing to add to.
          <APIErrorBoundary fallbacks={{ default: () => null }}>
            <Suspense fallback={null}>
              <PhaseInviteeActionsSuspense
                phaseId={phaseRowId}
                isDraft={isDraft}
                otherPhases={otherPhases}
                isInviteOnlySaving={inviteOnly.isSaving}
                inviteButtonRef={inviteButtonRef}
                onStatus={announce}
              />
            </Suspense>
          </APIErrorBoundary>
        ) : null}
        <p aria-live="polite" className="sr-only">
          {status ? <span key={status.id}>{status.content}</span> : null}
        </p>
      </CardContent>
    </Card>
  );
}

function PhaseInviteeListSuspense({
  phaseId,
  isDraft,
  disabled,
  inviteButtonRef,
  onStatus,
}: InviteeListProps & { disabled: boolean }) {
  const t = useTranslations('decisions.processAdmin');
  const people = usePhaseInviteeList(phaseId);
  const membersHeadingId = useId();
  const invitees = people.filter(isOnInviteList);
  const members = people.filter((person) => !isOnInviteList(person));
  const draftSuffix = isDraft ? 'Draft' : '';

  if (people.length === 0) {
    return (
      <AdminEmptyState
        title={t(`phaseNoInvitees${draftSuffix}`)}
        description={t(`phaseNoInvitees${draftSuffix}Description`)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {invitees.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border">
          {invitees.map((invitee) => (
            <InviteeRow
              key={invitee.email}
              phaseId={phaseId}
              isDraft={isDraft}
              invitee={invitee}
              disabled={disabled}
              inviteButtonRef={inviteButtonRef}
              onStatus={onStatus}
            />
          ))}
        </ul>
      ) : null}
      {members.length > 0 ? (
        <section aria-labelledby={membersHeadingId}>
          <Header2
            id={membersHeadingId}
            className="font-sans text-sm font-normal text-muted-foreground"
          >
            {t('phaseMembersHeading')}
          </Header2>
          <ul
            aria-labelledby={membersHeadingId}
            className="flex flex-col divide-y divide-border"
          >
            {members.map((member) => (
              <MemberRow key={member.email} member={member} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function PhaseInviteeActionsSuspense({
  phaseId,
  isDraft,
  otherPhases,
  isInviteOnlySaving,
  inviteButtonRef,
  onStatus,
}: InviteeListProps & {
  otherPhases: DecisionPhase[];
  /** The invite-only switch is not confirmed yet, so nobody is added until it is. */
  isInviteOnlySaving: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');
  const { invitees, invite, copyFrom, isCopying } = usePhaseInvitees(phaseId);
  const [dialog, setDialog] = useState<'invite' | 'copy' | null>(null);
  const actionLabel = t(
    isDraft ? 'phaseAddPeopleAction' : 'phaseInvitePeopleAction',
  );
  const sources = otherPhases.flatMap((phase) =>
    phase.id !== null && phase.inviteOnly
      ? [{ id: phase.id, name: phase.name || phase.phaseId }]
      : [],
  );
  const takenEmails = useMemo(
    () => new Set(invitees.map((invitee) => invitee.email.toLowerCase())),
    [invitees],
  );

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        ref={inviteButtonRef}
        variant="outline"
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
        takenEmails={takenEmails}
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
              setDialog((current) => (current === 'copy' ? null : current));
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
  );
}

const STATUS_BADGE_VARIANT = {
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
      className="flex items-center gap-3 py-3"
      aria-busy={isRemoving}
    >
      <PersonItem
        person={invitee}
        description={t('inviteeStatusSince', { status, since })}
      />
      <StatusBadge variant={STATUS_BADGE_VARIANT[invitee.status]} icon={false}>
        {status}
      </StatusBadge>
      {disabled ? null : (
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

/** Not on the invite list, so there is nothing to resend or remove. */
function MemberRow({ member }: { member: PhaseInvitee }) {
  const t = useTranslations('decisions.processAdmin');
  const since = useRelativeTime(member.at, { style: 'long' });

  return (
    <li className="flex items-center gap-3 py-3">
      <PersonItem
        person={member}
        description={t('inviteeStatusSince', {
          status: t('inviteeStatus.joined'),
          since,
        })}
      />
    </li>
  );
}

function PersonItem({
  person,
  description,
}: {
  person: PhaseInvitee;
  description: string;
}) {
  const name = person.name || person.email;

  return (
    <ProfileItem
      className="min-w-0 flex-1"
      avatar={
        <ProfileAvatar
          profile={{ ...person.profile, name, email: person.email }}
          withLink={false}
          alt=""
          className="size-8 shrink-0"
        />
      }
      title={name}
      titleClassName="font-normal"
      description={description}
    />
  );
}
