// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProcessAdminAddResourceDialog } from './ProcessAdminAddResourceDialog';

type FormProps = {
  profileId: string;
  onSuccess: () => void;
  onCancel: () => void;
};

const { stubForm } = vi.hoisted(() => ({
  stubForm:
    (name: string) =>
    ({ profileId, onSuccess, onCancel }: FormProps) => (
      <div data-testid={name} data-profile-id={profileId}>
        <button type="button" onClick={onSuccess}>
          Submit {name}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel {name}
        </button>
      </div>
    ),
}));

vi.mock('@/components/Resources/AddResourceLinkForm', () => ({
  AddResourceLinkForm: stubForm('link-form'),
}));
vi.mock('@/components/Resources/AddResourceDocumentForm', () => ({
  AddResourceDocumentForm: stubForm('document-form'),
}));

afterEach(cleanup);

const renderDialog = () => {
  const onOpenChange = vi.fn();
  const onAdded = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProcessAdminAddResourceDialog
        profileId="profile-1"
        open
        onOpenChange={onOpenChange}
        onAdded={onAdded}
        finalFocus
      />
    </NextIntlClientProvider>,
  );
  return { onOpenChange, onAdded, user: userEvent.setup() };
};

describe('ProcessAdminAddResourceDialog', () => {
  it('opens on the link form for the process profile', () => {
    renderDialog();

    expect(screen.getByRole('dialog', { name: 'Add Resource' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Link' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      screen.getByTestId('link-form').getAttribute('data-profile-id'),
    ).toBe('profile-1');
  });

  it('keeps Document selected when it is pressed twice', async () => {
    const { user } = renderDialog();
    const documentToggle = screen.getByRole('button', { name: 'Document' });

    await user.click(documentToggle);
    await user.click(documentToggle);

    expect(documentToggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('document-form')).toBeTruthy();
    expect(screen.queryByTestId('link-form')).toBeNull();
  });

  it('reports an add separately from a cancel', async () => {
    const { user, onAdded, onOpenChange } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Cancel link-form' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onAdded).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Submit link-form' }));
    expect(onAdded).toHaveBeenCalledTimes(1);
  });
});
