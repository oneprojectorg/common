'use client';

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
import { ProfileItem } from '@op/sense/ProfileItem';
import { StatusBadge } from '@op/sense/StatusBadge';
import { type ReactNode, useRef } from 'react';
import { flushSync } from 'react-dom';
import { LuLink } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProfileAvatar } from '@/components/ProfileAvatar';

import { AdminEmptyState } from './AdminEmptyState';
import type { AdminPhaseKind } from './adminPhaseKind';
import type { InviteeStatus, PhaseInvitee } from './usePhaseInvitees';

export function PhasePeopleCard({
  kind,
  isDraft,
  isInviteOnly,
  invitees,
  disabled,
  onMakeInviteOnly,
}: {
  kind: AdminPhaseKind;
  isDraft: boolean;
  isInviteOnly: boolean;
  invitees: PhaseInvitee[];
  disabled: boolean;
  onMakeInviteOnly: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const draftSuffix = isDraft ? 'Draft' : '';
  const bodyRef = useRef<HTMLDivElement>(null);
  const makeInviteOnly = () => {
    flushSync(onMakeInviteOnly);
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
        {invitees.map((invitee) => (
          <InviteeRow
            key={invitee.email}
            kind={kind}
            isDraft={isDraft}
            invitee={invitee}
          />
        ))}
      </ul>
    );
  }

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>{t(`phasePeopleTab${kind}`)}</CardTitle>
        <CardDescription>{t(`phasePeopleDescription${kind}`)}</CardDescription>
      </CardHeader>
      <CardContent>
        <div
          ref={bodyRef}
          tabIndex={-1}
          aria-live="polite"
          className="rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {body}
        </div>
      </CardContent>
    </Card>
  );
}

const STATUS_BADGE_VARIANT = {
  invited: 'inactive',
  joined: 'in-progress',
  done: 'success',
} as const satisfies Record<InviteeStatus, string>;

function InviteeRow({
  kind,
  isDraft,
  invitee,
}: {
  kind: AdminPhaseKind;
  isDraft: boolean;
  invitee: PhaseInvitee;
}) {
  const t = useTranslations('decisions.processAdmin');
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
    </li>
  );
}
