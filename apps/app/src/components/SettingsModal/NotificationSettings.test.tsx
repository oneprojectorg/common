// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { NotificationSettings } from './NotificationSettings';

const notifications = {
  replies: { email: true, sms: true, inApp: true },
  follows: { email: true, sms: false, inApp: false },
  processUpdates: { email: false, sms: true, inApp: true },
  relationshipRequests: { email: true, sms: true, inApp: true },
};

const renderSettings = ({
  email = 'member@example.test',
  phone = '+15555550100',
}: { email?: string | null; phone?: string | null } = {}) => {
  const setNotification = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <NotificationSettings
        email={email}
        phone={phone}
        notifications={notifications}
        setNotification={setNotification}
        onGoToAccount={vi.fn()}
      />
    </NextIntlClientProvider>,
  );
  return { setNotification, user: userEvent.setup() };
};

const switchIn = (group: string, channel: string) =>
  within(screen.getByRole('group', { name: group })).getByRole('switch', {
    name: channel,
  });

afterEach(cleanup);

describe('NotificationSettings', () => {
  it('shows one labelled switch per topic and channel, reflecting the stored preference', () => {
    renderSettings();

    expect(
      switchIn('Things you follow', 'Email').getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      switchIn('Things you follow', 'SMS').getAttribute('aria-checked'),
    ).toBe('false');
    expect(
      switchIn('Process updates', 'Email').getAttribute('aria-checked'),
    ).toBe('false');
    expect(
      switchIn('Process updates', 'SMS').getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      switchIn('Things you follow', 'In-app').getAttribute('aria-checked'),
    ).toBe('false');
    expect(
      switchIn('Process updates', 'In-app').getAttribute('aria-checked'),
    ).toBe('true');
    expect(screen.getAllByRole('switch')).toHaveLength(12);
  });

  it('given a member turns a channel off, then it reports the topic, the channel and the new value', async () => {
    const { setNotification, user } = renderSettings();

    await user.click(switchIn('Relationship requests', 'Email'));

    expect(setNotification).toHaveBeenCalledWith(
      'relationshipRequests',
      'email',
      false,
    );
  });

  it('given the senders do not honour SMS yet, then every SMS switch is disabled and inert', async () => {
    const { setNotification, user } = renderSettings();

    const smsSwitch = switchIn('Process updates', 'SMS');
    expect(
      smsSwitch.hasAttribute('disabled') ||
        smsSwitch.getAttribute('aria-disabled') === 'true',
    ).toBe(true);

    await user.click(smsSwitch);
    expect(setNotification).not.toHaveBeenCalled();
  });

  it('given a member with no phone number, then the SMS switches are not offered', () => {
    renderSettings({ phone: null });

    expect(screen.getAllByRole('switch')).toHaveLength(8);
    expect(
      within(
        screen.getByRole('group', { name: 'Process updates' }),
      ).queryByRole('switch', { name: 'SMS' }),
    ).toBeNull();
  });

  it('given a member with no email and no phone, then the in-app switch is still offered for every topic', () => {
    renderSettings({ email: null, phone: null });

    expect(screen.getAllByRole('switch')).toHaveLength(4);
    for (const group of [
      'Your proposals and comments',
      'Things you follow',
      'Process updates',
      'Relationship requests',
    ]) {
      expect(switchIn(group, 'In-app')).toBeTruthy();
    }
  });

  it('given a member turns in-app on, then it reports the topic, the in-app channel and the new value', async () => {
    const { setNotification, user } = renderSettings();

    await user.click(switchIn('Things you follow', 'In-app'));

    expect(setNotification).toHaveBeenCalledWith('follows', 'inApp', true);
  });
});
