'use client';

import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@op/sense/Field';
import { Header3 } from '@op/sense/Header';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { Switch } from '@op/sense/Switch';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';
import { i18nConfig } from '@/lib/i18n/config';

import { localeDisplayNames, useLocaleSwitch } from '../LocaleChooser';
import { SignInChannelRow } from './SignInChannelRow';
import { useSignInChannels } from './useSignInChannels';

interface AccountSettingsProps {
  email: string | null;
  phone: string | null;
  twoStepEnabled: boolean;
  setTwoStepEnabled: (enabled: boolean) => void;
  showTwoStep: boolean;
}

export const AccountSettings = ({
  email,
  phone,
  twoStepEnabled,
  setTwoStepEnabled,
  showTwoStep,
}: AccountSettingsProps) => {
  const t = useTranslations('settings');
  const { requestChannelCode, verifyChannelCode } = useSignInChannels();
  const twoStepId = useId();
  const twoStepHintId = useId();
  const hasBothChannels = Boolean(email && phone);

  let twoStepHint = t('twoStepHint');
  if (!email) {
    twoStepHint = t('twoStepNeedsEmail');
  } else if (!phone) {
    twoStepHint = t('twoStepNeedsPhone');
  }

  return (
    <div className="flex flex-col gap-4">
      <Header3>{t('accountTab')}</Header3>
      <div className="flex flex-col gap-6">
        <SignInChannelRow
          channel="email"
          value={email}
          otherValue={phone}
          onRequestCode={requestChannelCode}
          onVerifyCode={verifyChannelCode}
        />
        <SignInChannelRow
          channel="phone"
          value={phone}
          otherValue={email}
          onRequestCode={requestChannelCode}
          onVerifyCode={verifyChannelCode}
        />
        {showTwoStep ? (
          <Field orientation="horizontal" className="items-start gap-4">
            <FieldContent>
              <FieldLabel htmlFor={twoStepId}>{t('twoStepTitle')}</FieldLabel>
              <FieldDescription id={twoStepHintId}>
                {twoStepHint}
              </FieldDescription>
            </FieldContent>
            <Switch
              id={twoStepId}
              aria-describedby={twoStepHintId}
              checked={hasBothChannels && twoStepEnabled}
              disabled={!hasBothChannels}
              onCheckedChange={setTwoStepEnabled}
            />
          </Field>
        ) : null}
        <LanguageField />
      </div>
    </div>
  );
};

const languageItems = i18nConfig.locales.map((locale) => ({
  value: locale,
  label: localeDisplayNames[locale],
}));

const LanguageField = () => {
  const t = useTranslations('settings');
  const { currentLocale, switchLocale } = useLocaleSwitch();
  const triggerId = useId();
  const descriptionId = useId();

  return (
    <Field className="gap-3 sm:flex-row sm:items-center sm:gap-4 sm:*:w-auto">
      <FieldContent className="gap-0">
        <FieldLabel htmlFor={triggerId}>{t('languageTitle')}</FieldLabel>
        <FieldDescription id={descriptionId}>
          {t('languageHint')}
        </FieldDescription>
      </FieldContent>
      <Select
        items={languageItems}
        value={currentLocale}
        onValueChange={(value) => {
          if (value) {
            switchLocale(value);
          }
        }}
      >
        <SelectTrigger
          id={triggerId}
          aria-describedby={descriptionId}
          className="w-full sm:w-auto sm:min-w-30"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {languageItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                <span lang={item.value}>{item.label}</span>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
};
