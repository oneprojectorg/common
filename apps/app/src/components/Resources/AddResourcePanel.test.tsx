// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { AddResourcePanel } from './AddResourcePanel';

vi.mock('./AddResourceLinkForm', () => ({
  AddResourceLinkForm: () => <div data-testid="link-form" />,
}));
vi.mock('./AddResourceDocumentForm', () => ({
  AddResourceDocumentForm: () => <div data-testid="document-form" />,
}));

afterEach(cleanup);

const renderPanel = () => {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <AddResourcePanel profileId="profile-1" onClose={vi.fn()} />
    </NextIntlClientProvider>,
  );
  return userEvent.setup();
};

describe('AddResourcePanel', () => {
  it('opens on the link form', () => {
    renderPanel();

    expect(
      screen.getByRole('button', { name: 'Link' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.getByTestId('link-form')).toBeTruthy();
  });

  it('keeps Document selected when it is pressed twice', async () => {
    const user = renderPanel();
    const documentToggle = screen.getByRole('button', { name: 'Document' });

    await user.click(documentToggle);
    await user.click(documentToggle);

    expect(documentToggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('document-form')).toBeTruthy();
    expect(screen.queryByTestId('link-form')).toBeNull();
  });
});
