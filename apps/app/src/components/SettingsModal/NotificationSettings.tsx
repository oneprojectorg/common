'use client';

import { Button } from '@op/sense/Button';
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@op/sense/Field';
import { Header3 } from '@op/sense/Header';
import { Switch } from '@op/sense/Switch';
import { type ReactNode, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

export type NotificationTopic =
  | 'replies'
  | 'follows'
  | 'processUpdates'
  | 'relationshipRequests';

export interface NotificationChannels {
  email: boolean;
  sms: boolean;
  inApp: boolean;
}

export type NotificationPreferences = Record<
  NotificationTopic,
  NotificationChannels
>;

interface NotificationSettingsProps {
  email: string | null;
  phone: string | null;
  notifications: NotificationPreferences;
  setNotification: (
    topic: NotificationTopic,
    channel: keyof NotificationChannels,
    enabled: boolean,
  ) => void;
  onGoToAccount: () => void;
}

const TOPICS: Array<NotificationTopic> = [
  'replies',
  'follows',
  'processUpdates',
  'relationshipRequests',
];

export const NotificationSettings = ({
  email,
  phone,
  notifications,
  setNotification,
  onGoToAccount,
}: NotificationSettingsProps) => {
  const t = useTranslations('settings');

  const accountLink = (chunks: ReactNode) => (
    <Button
      variant="link"
      size="inline"
      className="text-sm"
      onClick={onGoToAccount}
    >
      {chunks}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <Header3>{t('notificationsTab')}</Header3>
      <div className="flex flex-col divide-y">
        {TOPICS.map((topic) => (
          <NotificationRow
            key={topic}
            topic={topic}
            channels={notifications[topic]}
            hasEmail={Boolean(email)}
            hasPhone={Boolean(phone)}
            onChange={(channel, enabled) =>
              setNotification(topic, channel, enabled)
            }
          />
        ))}
      </div>
      {phone ? (
        <p className="mt-2 text-sm text-muted-foreground">
          {t('smsComingSoon')}
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          {t.rich('addPhoneForTexts', { link: accountLink })}
        </p>
      )}
      {email ? null : (
        <p className="mt-2 text-sm text-muted-foreground">
          {t.rich('addEmailForEmails', { link: accountLink })}
        </p>
      )}
    </div>
  );
};

const NotificationRow = ({
  topic,
  channels,
  hasEmail,
  hasPhone,
  onChange,
}: {
  topic: NotificationTopic;
  channels: NotificationChannels;
  hasEmail: boolean;
  hasPhone: boolean;
  onChange: (channel: keyof NotificationChannels, enabled: boolean) => void;
}) => {
  const t = useTranslations('settings');
  const tShared = useTranslations();
  const copy = useTopicCopy(topic);
  const descriptionId = useId();

  return (
    // a fieldset's padding lands below its legend, so the row spacing sits on a wrapper
    <div className="py-8 first:pt-0 last:pb-0">
      <FieldSet aria-describedby={descriptionId} className="min-w-0 gap-0">
        <FieldLegend variant="label" className="mb-0">
          {copy.title}
        </FieldLegend>
        {/* undo Sense's nth-last-2 pull-up: here the switches, not a label, follow */}
        <FieldDescription id={descriptionId} className="nth-last-2:mt-0">
          {copy.hint}
        </FieldDescription>
        <div className="mt-5 flex flex-wrap gap-x-9 gap-y-3">
          <ChannelSwitch
            label={t('inAppLabel')}
            checked={channels.inApp}
            onCheckedChange={(enabled) => onChange('inApp', enabled)}
          />
          {hasEmail ? (
            <ChannelSwitch
              label={tShared('Email')}
              checked={channels.email}
              onCheckedChange={(enabled) => onChange('email', enabled)}
            />
          ) : null}
          {hasPhone ? (
            // Disabled until the senders honour the stored preference (ADR 0004).
            <ChannelSwitch
              label={t('smsLabel')}
              checked={channels.sms}
              disabled
              onCheckedChange={(enabled) => onChange('sms', enabled)}
            />
          ) : null}
        </div>
      </FieldSet>
    </div>
  );
};

const ChannelSwitch = ({
  label,
  checked,
  disabled = false,
  onCheckedChange,
}: {
  label: string;
  checked: boolean;
  /** Greys the switch out. Omit for an editable channel. */
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) => {
  const id = useId();

  return (
    <Field orientation="horizontal" className="w-auto gap-5">
      <FieldLabel htmlFor={id} className="font-normal">
        {label}
      </FieldLabel>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </Field>
  );
};

const useTopicCopy = (topic: NotificationTopic) => {
  const t = useTranslations('settings');

  switch (topic) {
    case 'replies':
      return { title: t('repliesTitle'), hint: t('repliesHint') };
    case 'follows':
      return { title: t('followsTitle'), hint: t('followsHint') };
    case 'processUpdates':
      return {
        title: t('processUpdatesTitle'),
        hint: t('processUpdatesHint'),
      };
    case 'relationshipRequests':
      return {
        title: t('relationshipRequestsTitle'),
        hint: t('relationshipRequestsHint'),
      };
  }
};
