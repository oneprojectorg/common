// @vitest-environment jsdom
import { installMemoryStorage } from '@/testing/memoryStorage';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { RankedCountIntroDialog } from './RankedCountIntroDialog';

const dialog = (instanceId: string) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <RankedCountIntroDialog instanceId={instanceId} />
  </NextIntlClientProvider>
);

const renderDialog = (instanceId = 'instance') => render(dialog(instanceId));

describe('RankedCountIntroDialog', () => {
  beforeEach(installMemoryStorage);
  afterEach(cleanup);

  it('explains the count the first time the screen opens', () => {
    renderDialog();

    expect(
      screen.getByRole('dialog', { name: 'Points decide the order' }),
    ).toBeTruthy();
    expect(screen.getByText('60 points')).toBeTruthy();
    expect(screen.getByText('40 points')).toBeTruthy();
  });

  it('stays closed for a decision once the admin has reviewed the count', () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Review the count' }));
    cleanup();

    renderDialog();
    expect(screen.queryByRole('dialog')).toBeNull();

    cleanup();
    renderDialog('another-instance');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('opens for the next decision when the admin navigates without a remount', () => {
    const { rerender } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Review the count' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    rerender(dialog('another-instance'));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
