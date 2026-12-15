// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { SettingsModal } from './index';

const flags = vi.hoisted((): Record<string, boolean> => ({}));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => flags[key] ?? false,
}));

vi.mock('@/utils/UserProvider', () => ({
  useRequiredUser: () => ({
    user: {
      email: 'ada@example.com',
      phone: '+15005550100',
      name: 'Ada',
      profile: { name: 'Ada' },
    },
  }),
}));

vi.mock('@op/hooks', () => ({ useMediaQuery: () => false }));

vi.mock('../LocaleChooser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../LocaleChooser')>()),
  useLocaleSwitch: () => ({ currentLocale: 'en', switchLocale: vi.fn() }),
}));

vi.mock('./useSignInChannels', () => ({
  useSignInChannels: () => ({
    requestChannelCode: vi.fn(),
    verifyChannelCode: vi.fn(),
  }),
}));

vi.mock('./SignInChannelRow', () => ({ SignInChannelRow: () => null }));

vi.mock('./NotificationSettingsPane', () => ({
  NotificationSettingsPane: () => null,
}));

vi.mock('./PrivacySettings', () => ({ PrivacySettings: () => null }));

vi.mock('../PersonalDataExport/DownloadDataAction', () => ({
  DownloadDataAction: () => null,
  DownloadDataPartialNotice: () => null,
}));

const renderModal = (enabled: { settingsModal?: boolean }) => {
  flags.settings_modal = enabled.settingsModal ?? false;

  const view = render(<SettingsModalWithMessages />);

  return {
    dialog: screen.getByRole('dialog', { name: 'Settings' }),
    rerender: () => view.rerender(<SettingsModalWithMessages />),
  };
};

const SettingsModalWithMessages = () => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <SettingsModal open onOpenChange={vi.fn()} />
  </NextIntlClientProvider>
);

const tabNames = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole('tab')
    .map((tab) => tab.textContent);

describe('SettingsModal', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows only the finished sections while the flag is off', () => {
    const { dialog } = renderModal({});

    expect(tabNames(dialog)).toEqual(['Account', 'Notifications', 'Your data']);
    expect(within(dialog).getByRole('tab', { name: 'Account' })).toHaveProperty(
      'ariaSelected',
      'true',
    );
    expect(within(dialog).getByRole('combobox')).toBeTruthy();
    expect(within(dialog).queryByRole('switch')).toBeNull();
  });

  it('opens on the section it is given', () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <SettingsModal
          open
          onOpenChange={vi.fn()}
          initialSection="notifications"
        />
      </NextIntlClientProvider>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Settings' });

    expect(
      within(dialog).getByRole('tab', { name: 'Notifications' }),
    ).toHaveProperty('ariaSelected', 'true');
  });

  it('shows Your data with only the download row while the flag is off', async () => {
    const { dialog } = renderModal({});

    await userEvent.click(
      within(dialog).getByRole('tab', { name: 'Your data' }),
    );

    expect(
      within(dialog).getByRole('heading', { name: 'Download your data' }),
    ).toBeTruthy();
    expect(
      within(dialog).queryByRole('heading', { name: 'Delete account' }),
    ).toBeNull();
  });

  it('shows Privacy, two-step verification and account deletion while the flag is on', async () => {
    const { dialog } = renderModal({ settingsModal: true });

    expect(tabNames(dialog)).toEqual([
      'Account',
      'Privacy',
      'Notifications',
      'Your data',
    ]);
    expect(within(dialog).getByRole('switch')).toBeTruthy();

    await userEvent.click(
      within(dialog).getByRole('tab', { name: 'Your data' }),
    );

    expect(
      within(dialog).getByRole('heading', { name: 'Delete account' }),
    ).toBeTruthy();
    expect(
      within(dialog).getByRole('heading', { name: 'Download your data' }),
    ).toBeTruthy();
  });

  it('falls back to Account when the open section is switched off', async () => {
    const { dialog, rerender } = renderModal({ settingsModal: true });

    await userEvent.click(within(dialog).getByRole('tab', { name: 'Privacy' }));
    flags.settings_modal = false;
    rerender();

    expect(within(dialog).getByRole('tab', { name: 'Account' })).toHaveProperty(
      'ariaSelected',
      'true',
    );
    expect(within(dialog).getByRole('combobox')).toBeTruthy();
  });
});
