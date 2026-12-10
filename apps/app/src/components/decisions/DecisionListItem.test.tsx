// @vitest-environment jsdom
import { type DecisionProfile, ProcessStatus } from '@op/api/encoders';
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

const decision = (status: ProcessStatus): DecisionProfile => ({
  id: '00000000-0000-4000-8000-000000000001',
  type: 'decision',
  slug: 'community-fund',
  name: 'Community Fund',
  city: null,
  state: null,
  bio: null,
  mission: null,
  email: null,
  website: null,
  processInstance: {
    id: 'instance-1',
    profileId: null,
    name: 'Community Fund',
    description: null,
    instanceData: { phases: [] },
    currentStateId: null,
    status,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    access: {
      admin: true,
      delete: true,
      update: true,
      read: true,
      create: true,
      inviteMembers: true,
      review: true,
      submitProposals: true,
      vote: true,
      developProposals: true,
    },
  },
});

const renderCard = (status: ProcessStatus) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <DecisionListItem item={decision(status)} />
    </NextIntlClientProvider>,
  );

const cardHref = () =>
  screen.getByRole('link', { name: /Community Fund/ }).getAttribute('href');

const openMenu = async () => {
  await userEvent.click(
    screen.getByRole('button', { name: en.decisions.decisionOptionsLabel }),
  );
  await screen.findByRole('menuitem', { name: en.decisions.duplicateAction });
};

const settingsItem = () =>
  screen.queryByRole('menuitem', { name: en.decisions.settingsAction });

describe('DecisionListItem', () => {
  beforeEach(() => {
    flags.clear();
  });

  afterEach(cleanup);

  it('opens a draft on the process page with the new process admin', () => {
    flags.set('new_process_admin_enabled', true);
    renderCard(ProcessStatus.DRAFT);

    expect(cardHref()).toBe('/en/decisions/community-fund');
  });

  it('opens a draft in the old editor without it', () => {
    renderCard(ProcessStatus.DRAFT);

    expect(cardHref()).toBe('/en/decisions/community-fund/edit');
  });

  it.each([true, false])(
    'opens a published process on its page (new process admin: %s)',
    (isProcessPageEnabled) => {
      flags.set('new_process_admin_enabled', isProcessPageEnabled);
      renderCard(ProcessStatus.PUBLISHED);

      expect(cardHref()).toBe('/en/decisions/community-fund');
    },
  );

  it.each([
    ProcessStatus.DRAFT,
    ProcessStatus.PUBLISHED,
    ProcessStatus.COMPLETED,
  ])(
    'leaves Settings out of a %s card menu with the new process admin, keeping Duplicate',
    async (status) => {
      flags.set('new_process_admin_enabled', true);
      renderCard(status);
      await openMenu();

      expect(settingsItem()).toBeNull();
    },
  );

  it('links Settings to the old editor without the new process admin', async () => {
    renderCard(ProcessStatus.PUBLISHED);
    await openMenu();

    expect(settingsItem()?.getAttribute('href')).toBe(
      '/en/decisions/community-fund/edit',
    );
  });
});
