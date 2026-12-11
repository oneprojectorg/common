'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useRequiredUser } from '@/utils/UserProvider';
import { useMediaQuery } from '@op/hooks';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { screens } from '@op/styles/constants';
import { type ReactNode, useRef, useState } from 'react';
import { LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { AccountSettings } from './AccountSettings';
import { NotificationSettingsPane } from './NotificationSettingsPane';
import { PrivacySettings } from './PrivacySettings';
import { YourDataSettings } from './YourDataSettings';
import { formatChannelValue } from './signInChannels';
import { useSettingsMockState } from './useSettingsMockState';

interface SettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type SettingsSection = 'account' | 'privacy' | 'notifications' | 'data';

export const SettingsModal = ({ open, onOpenChange }: SettingsModalProps) => {
  const t = useTranslations('settings');
  const tShared = useTranslations();
  const { user } = useRequiredUser();
  // arrow keys follow the layout: up/down in the sidebar, left/right in the strip
  const isSidebarLayout = useMediaQuery(`(min-width: ${screens.sm})`);
  const [section, setSection] = useState<SettingsSection>('account');
  const email = user.email ?? null;
  const phone = user.phone ? formatChannelValue('phone', user.phone) : null;
  const settings = useSettingsMockState();
  const accountTabRef = useRef<HTMLButtonElement>(null);
  const showUnreleasedSettings = useFeatureFlag('settings_modal');
  const downloadDataEnabled = useFeatureFlag('download-user-data');

  const goToAccount = () => {
    setSection('account');
    accountTabRef.current?.focus();
  };

  const allSections: Array<{
    value: SettingsSection;
    label: string;
    visible: boolean;
    content: ReactNode;
  }> = [
    {
      value: 'account',
      label: t('accountTab'),
      visible: true,
      content: (
        <AccountSettings
          email={email}
          phone={phone}
          twoStepEnabled={settings.twoStepEnabled}
          setTwoStepEnabled={settings.setTwoStepEnabled}
          showTwoStep={showUnreleasedSettings}
        />
      ),
    },
    {
      value: 'privacy',
      label: t('privacyTab'),
      visible: showUnreleasedSettings,
      content: (
        <PrivacySettings
          processes={settings.processes}
          userName={user.profile?.name ?? user.name ?? t('nameFallback')}
          setParticipationMode={settings.setParticipationMode}
        />
      ),
    },
    {
      value: 'notifications',
      label: t('notificationsTab'),
      visible: true,
      content: (
        <NotificationSettingsPane
          email={email}
          phone={phone}
          onGoToAccount={goToAccount}
        />
      ),
    },
    {
      value: 'data',
      label: t('yourDataTab'),
      visible: downloadDataEnabled || showUnreleasedSettings,
      content: (
        <YourDataSettings
          showDownloadData={downloadDataEnabled}
          showDeleteAccount={showUnreleasedSettings}
        />
      ),
    },
  ];
  const sections = allSections.filter((item) => item.visible);
  const activeSection = sections.some((item) => item.value === section)
    ? section
    : 'account';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* own close button: the built-in one's label isn't translated */}
      <DialogContent
        showCloseButton={false}
        className="overflow-hidden sm:h-160 sm:w-200 sm:max-w-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          {/* 14/20 in the Figma frame; Sense's default is 16/24 */}
          <DialogDescription className="text-sm">
            {t('description')}
          </DialogDescription>
        </DialogHeader>
        <DialogClose
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tShared('Close')}
              className="absolute end-4 top-4 z-20 opacity-70 hover:bg-transparent hover:opacity-100"
            />
          }
        >
          <LuX />
        </DialogClose>

        <Tabs
          value={activeSection}
          onValueChange={(value) => {
            const next = sections.find((item) => item.value === value);
            if (next) {
              setSection(next.value);
            }
          }}
          orientation={isSidebarLayout ? 'vertical' : 'horizontal'}
          className="min-h-0 flex-1 gap-0 sm:flex-row"
        >
          {/* a line strip on small screens, a sidebar from sm up */}
          <TabsList
            aria-label={t('sectionsLabel')}
            variant={isSidebarLayout ? 'sidebar' : 'line'}
            className="mx-4 mt-4 no-scrollbar flex h-auto w-auto shrink-0 justify-start overflow-x-auto border-b group-data-horizontal/tabs:h-auto group-data-vertical/tabs:h-auto sm:m-0 sm:w-55 sm:overflow-x-visible sm:border-b-0"
          >
            {sections.map(({ value, label }) => (
              <TabsTrigger
                key={value}
                ref={value === 'account' ? accountTabRef : undefined}
                value={value}
                className="flex-none px-2 font-normal"
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>

          {sections.map(({ value, content }) => (
            <TabsContent key={value} value={value} className={PANEL_CLASS_NAME}>
              {content}
            </TabsContent>
          ))}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};

// the panel is a focus stop (Base UI; it scrolls) so it needs a ring, inset so overflow can't clip it
const PANEL_CLASS_NAME =
  'min-w-0 overflow-y-auto [scrollbar-gutter:stable] px-4 pt-6 pb-8 focus-visible:inset-ring-3 focus-visible:inset-ring-ring/50 sm:p-8';
