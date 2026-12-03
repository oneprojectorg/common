'use client';

import type { DecisionPhase } from '@op/api/encoders';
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
import { StatusBadge } from '@op/sense/StatusBadge';
import { type ReactNode, useMemo, useRef, useState } from 'react';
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
import type {
  InviteeStatus,
  PhaseInvitee,
  PhaseInviteesState,
} from './usePhaseInvitees';

export function PhasePeopleCard({
  kind,
  isDraft,
  people,
  otherPhases,
  disabled,
}: {
  kind: AdminPhaseKind;
  isDraft: boolean;
  people: PhaseInviteesState;
  otherPhases: DecisionPhase[];
  disabled: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');
  const draftSuffix = isDraft ? 'Draft' : '';
  const actionLabel = t(
    isDraft ? 'phaseAddPeopleAction' : 'phaseInvitePeopleAction',
  );
  const bodyRef = useRef<HTMLDivElement>(null);
  const inviteButtonRef = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<'invite' | 'copy' | null>(null);
  const [status, setStatus] = useState<ReactNode>(null);
  if (disabled && dialog !== null) {
    setDialog(null);
  }
  const { isInviteOnly, invitees } = people;
  const sources = otherPhases.flatMap((phase) => {
    const source = people.getPeople(phase.phaseId);
    return source.isInviteOnly && source.invitees.length > 0
      ? [
          {
            phaseId: phase.phaseId,
            name: phase.name,
            count: source.invitees.length,
          },
        ]
      : [];
  });
  const takenEmails = useMemo(
    () => new Set(invitees.map((invitee) => invitee.email)),
    [invitees],
  );
  const makeInviteOnly = () => {
    flushSync(() => people.setInviteOnly(true));
    bodyRef.current?.focus();
  };

  let body: ReactNode;
  if (!isInviteOnly) {
    body = (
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
    );
  } else if (invitees.length === 0) {
    body = (
      <AdminEmptyState
        title={t(`phaseNoInvitees${draftSuffix}`)}
        description={t(`phaseNoInvitees${draftSuffix}Description`)}
      />
    );
  } else {
    body = (
      <ul className="flex flex-col divide-y divide-border">
        {invitees.map((invitee) => {
          const name = invitee.name || invitee.email;
          return (
            <InviteeRow
              key={invitee.email}
              kind={kind}
              isDraft={isDraft}
              invitee={invitee}
              disabled={disabled}
              onResend={() => {
                people.resend(invitee.email);
                setStatus(t.rich('inviteeResentStatus', { name, bdi }));
              }}
              onRemove={() => {
                people.remove(invitee.email);
                setStatus(t.rich('inviteeRemovedStatus', { name, bdi }));
                // The row's menu hands focus back to its trigger as it unmounts.
                requestAnimationFrame(() => inviteButtonRef.current?.focus());
              }}
            />
          );
        })}
      </ul>
    );
  }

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
          {body}
        </div>
        {isInviteOnly && !disabled ? (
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
          </div>
        ) : null}
        <p aria-live="polite" className="sr-only">
          {status}
        </p>
      </CardContent>
      <PhaseInviteDialog
        open={dialog === 'invite'}
        onOpenChange={(open) => setDialog(open ? 'invite' : null)}
        title={actionLabel}
        takenEmails={takenEmails}
        onInvite={(person) => {
          if (!disabled) {
            people.invite(person);
          }
        }}
      />
      <PhaseCopyInviteesDialog
        open={dialog === 'copy'}
        onOpenChange={(open) => setDialog(open ? 'copy' : null)}
        sources={sources}
        onCopy={(source) => {
          if (disabled) {
            return;
          }
          const count = people.copyFrom(source.phaseId);
          setDialog(null);
          setStatus(
            t.rich('inviteesCopiedStatus', {
              count,
              phaseName: source.name || source.phaseId,
              bdi,
            }),
          );
        }}
      />
    </Card>
  );
}

const STATUS_BADGE_VARIANT = {
  invited: 'inactive',
  joined: 'in-progress',
  done: 'success',
} as const satisfies Record<InviteeStatus, string>;

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

function InviteeRow({
  kind,
  isDraft,
  invitee,
  disabled,
  onResend,
  onRemove,
}: {
  kind: AdminPhaseKind;
  isDraft: boolean;
  invitee: PhaseInvitee;
  disabled: boolean;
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
    done: t(`inviteeStatus.done${kind}`),
  }[invitee.status];

  return (
    <li className="flex items-center gap-3 py-3">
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
