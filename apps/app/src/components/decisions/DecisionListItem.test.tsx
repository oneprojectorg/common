// @vitest-environment jsdom
import type { DecisionProfile } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { DecisionListItem } from './DecisionListItem';

const { flags } = vi.hoisted(() => ({ flags: new Map<string, boolean>() }));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => flags.get(key) ?? false,
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({}),
    decision: { deleteDecision: { useMutation: () => ({ mutate: vi.fn() }) } },
  },
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/decisions',
}));

vi.mock('@/hooks/useForesight', () => ({
  useForesight: () => ({ elementRef: { current: null } }),
}));

vi.mock('./DecisionCardHeader', () => ({
  DecisionCardHeader: ({ name }: { name: string }) => <span>{name}</span>,
}));

vi.mock('./DuplicateProcessModal', () => ({
  DuplicateProcessModal: () => null,
}));

const decision = (status: 'draft' | 'published') =>
  ({
    slug: 'community-fund',
    name: 'Community Fund',
    processInstance: {
      id: 'instance-1',
      name: 'Community Fund',
      status,
      currentStateId: null,
      instanceData: { phases: [] },
      access: { admin: true, delete: true },
    },
  }) as unknown as DecisionProfile;

const renderCard = (status: 'draft' | 'published') =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <DecisionListItem item={decision(status)} />
    </NextIntlClientProvider>,
  );

const cardHref = () =>
  screen.getByRole('link', { name: /Community Fund/ }).getAttribute('href');

const settingsHref = async () => {
  await userEvent.click(
    screen.getByRole('button', { name: en.decisions.decisionOptionsLabel }),
  );
  return (
    await screen.findByRole('menuitem', { name: en.decisions.settingsAction })
  ).getAttribute('href');
};

describe('DecisionListItem', () => {
  beforeEach(() => {
    flags.clear();
  });

  afterEach(cleanup);

  it('opens a draft and its Settings on the process page with the new process admin', async () => {
    flags.set('new_process_admin_enabled', true);
    renderCard('draft');

    expect(cardHref()).toBe('/en/decisions/community-fund');
    expect(await settingsHref()).toBe('/en/decisions/community-fund');
  });

  it('opens a draft and its Settings in the old editor without it', async () => {
    renderCard('draft');

    expect(cardHref()).toBe('/en/decisions/community-fund/edit');
    expect(await settingsHref()).toBe('/en/decisions/community-fund/edit');
  });

  it('opens a published process on its page either way', () => {
    renderCard('published');

    expect(cardHref()).toBe('/en/decisions/community-fund');
  });
});
