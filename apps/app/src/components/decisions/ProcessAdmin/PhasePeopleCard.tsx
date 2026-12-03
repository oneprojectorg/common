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
import type { ReactNode } from 'react';
import { LuLink } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProfileAvatar } from '@/components/ProfileAvatar';

import { AdminEmptyState } from './AdminEmptyState';
import type { AdminPhaseKind } from './adminPhaseKind';
import type { InviteeStatus, PhaseInvitee } from './usePhaseInvitees';

const STATUS_BADGE_VARIANT = {
  invited: 'inactive',
  joined: 'in-progress',
  done: 'success',
} as const satisfies Record<InviteeStatus, string>;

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

  let body: ReactNode;
  if (!isInviteOnly) {
    body = (
      <Alert variant="info" role="note">
        <LuLink aria-hidden />
        <AlertTitle className="md:pe-16">
          {t('phaseOpenToAnyoneTitle')}
        </AlertTitle>
        {disabled ? null : (
          <>
            <AlertDescription className="md:pe-16">
              {t('phaseOpenToAnyoneDescription')}
            </AlertDescription>
            <AlertAction>
              <Button variant="link" size="sm" onClick={onMakeInviteOnly}>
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
        title={t(isDraft ? 'phaseNoInviteesDraft' : 'phaseNoInvitees')}
        description={t(
          isDraft
            ? 'phaseNoInviteesDraftDescription'
            : 'phaseNoInviteesDescription',
        )}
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
      <CardContent>{body}</CardContent>
    </Card>
  );
}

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
  let status = t(isDraft ? 'inviteeStatus.added' : 'inviteeStatus.invited');
  if (invitee.status === 'joined') {
    status = t('inviteeStatus.joined');
  } else if (invitee.status === 'done') {
    status = t(`inviteeStatus.done${kind}`);
  }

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
