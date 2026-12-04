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
import { ProfileItem } from '@op/sense/ProfileItem';
import { Skeleton } from '@op/sense/Skeleton';
import { StatusBadge } from '@op/sense/StatusBadge';
import {
  type ReactNode,
  type RefObject,
  Suspense,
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
  PhaseCopyInviteesDialog,
  PhaseInviteDialog,
} from './PhaseInviteDialogs';
import type { AdminPhaseKind } from './adminPhaseKind';
import {
  type PhaseInviteOnlyState,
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
  const [status, setStatus] = useState<ReactNode>(null);
  // Only a saved phase is invite only, so an invite-only phase always has a row to list.
  const phaseRowId = inviteOnly.isInviteOnly ? phase.id : null;
  const makeInviteOnly = () => {
    flushSync(() => inviteOnly.setInviteOnly(true));
    bodyRef.current?.focus();
  };

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>{t(`phasePeopleTab${kind}`)}</CardTitle>
        <CardDescription>{t(`phasePeopleDescription${kind}`)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div
          ref={bodyRef}
          tabIndex={-1}
          aria-live="polite"
          className="rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {phaseRowId ? (
            <APIErrorBoundary
              fallbacks={{
                default: () => (
                  <p className="text-muted-foreground">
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
                  onStatus={setStatus}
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
                inviteButtonRef={inviteButtonRef}
                onStatus={setStatus}
              />
            </Suspense>
          </APIErrorBoundary>
        ) : null}
        <p aria-live="polite" className="sr-only">
          {status}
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
  const { invitees, resend, remove, removingId } = usePhaseInvitees(phaseId);
  const draftSuffix = isDraft ? 'Draft' : '';

  if (invitees.length === 0) {
    return (
      <AdminEmptyState
        title={t(`phaseNoInvitees${draftSuffix}`)}
        description={t(`phaseNoInvitees${draftSuffix}Description`)}
      />
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border">
      {invitees.map((invitee) => {
        const name = invitee.name || invitee.email;
        return (
          <InviteeRow
            key={invitee.profileUserId}
            isDraft={isDraft}
            invitee={invitee}
            disabled={disabled}
            isRemoving={removingId === invitee.profileUserId}
            onResend={() =>
              resend(invitee.profileUserId, {
                onSuccess: () =>
                  onStatus(t.rich('inviteeResentStatus', { name, bdi })),
              })
            }
            onRemove={() =>
              remove(invitee.profileUserId, {
                onSuccess: () => {
                  onStatus(t.rich('inviteeRemovedStatus', { name, bdi }));
                  // The row took its menu along. Focus that went with it moves to the invite button.
                  requestAnimationFrame(() => {
                    const focused = document.activeElement;
                    if (
                      !focused ||
                      focused === document.body ||
                      !focused.isConnected
                    ) {
                      inviteButtonRef.current?.focus();
                    }
                  });
                },
              })
            }
          />
        );
      })}
    </ul>
  );
}

function PhaseInviteeActionsSuspense({
  phaseId,
  isDraft,
  otherPhases,
  inviteButtonRef,
  onStatus,
}: InviteeListProps & { otherPhases: DecisionPhase[] }) {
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
        onClick={() => setDialog('invite')}
      >
        <LuUserPlus className="size-4" aria-hidden />
        {actionLabel}
      </Button>
      {sources.length > 0 ? (
        <Button variant="link" onClick={() => setDialog('copy')}>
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
          copyFrom(source.id, {
            onSuccess: ({ addedCount }) => {
              setDialog(null);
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
  isDraft,
  invitee,
  disabled,
  isRemoving,
  onResend,
  onRemove,
}: {
  isDraft: boolean;
  invitee: PhaseInvitee;
  disabled: boolean;
  isRemoving: boolean;
  onResend: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const since = useRelativeTime(invitee.at, { style: 'long' });
  const name = invitee.name || invitee.email;
  const status = {
    invited: t(isDraft ? 'inviteeStatus.added' : 'inviteeStatus.invited'),
    joined: t('inviteeStatus.joined'),
  }[invitee.status];

  return (
    <li className="flex items-center gap-3 py-3" aria-busy={isRemoving}>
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
      {disabled ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={isRemoving}
                aria-label={t('inviteeActionsLabel', { name })}
              />
            }
          >
            <LuEllipsisVertical className="size-4" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="bottom" align="end" className="min-w-44">
            {!isDraft && invitee.status === 'invited' ? (
              <DropdownMenuItem onClick={onResend}>
                {t('resendInviteAction')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem variant="destructive" onClick={onRemove}>
              {tShared('Remove')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}
