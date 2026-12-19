// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { useProposalProjectActions } from './useProposalProjectActions';

const INSTANCE_ID = '00000000-0000-4000-8000-000000000010';

const { flag, answer, queryOptions, push } = vi.hoisted(() => ({
  flag: { isEnabled: true },
  answer: {
    data: undefined as
      | {
          items: Array<{
            proposalId: string;
            projectId: string;
            slug: string;
            name: string;
          }>;
          canCreateProjects: boolean;
        }
      | undefined,
  },
  queryOptions: vi.fn(),
  push: vi.fn(),
}));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: () => flag.isEnabled,
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en/decisions/a-decision',
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    projects: {
      listByProposals: {
        useQuery: (_input: object, options: { enabled: boolean }) => {
          queryOptions(options);
          return { data: options.enabled ? answer.data : undefined };
        },
      },
    },
  },
}));

const Harness = () => {
  const getAction = useProposalProjectActions({
    instanceId: INSTANCE_ID,
    proposalIds: ['converted', 'open'],
  });

  return (
    <>
      <div data-testid="converted">{getAction('converted')}</div>
      <div data-testid="open">{getAction('open')}</div>
    </>
  );
};

const renderHarness = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Harness />
    </NextIntlClientProvider>,
  );

const converted = {
  proposalId: 'converted',
  projectId: 'project-1',
  slug: 'safer-crossing',
  name: 'Safer crossing',
};

describe('useProposalProjectActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    flag.isEnabled = true;
    answer.data = { items: [converted], canCreateProjects: true };
  });

  afterEach(cleanup);

  it('offers Open project on a proposal that is a project, and Create project on the others to a caller who may create', async () => {
    renderHarness();

    const openLink = screen.getByRole('link', {
      name: 'Open project: Safer crossing',
    });
    expect(openLink.getAttribute('href')).toContain('/projects/safer-crossing');
    expect(
      screen.getByTestId('converted').querySelector('button'),
    ).toBeNull();

    await userEvent.click(
      screen.getByRole('button', { name: 'Create project' }),
    );
    expect(push).toHaveBeenCalledWith(
      `/en/projects/new?processInstanceId=${INSTANCE_ID}&proposalId=open`,
    );
  });

  it('offers no Create project to a caller the server does not allow', () => {
    answer.data = { items: [converted], canCreateProjects: false };
    renderHarness();

    expect(screen.queryByRole('button', { name: 'Create project' })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Open project: Safer crossing' }),
    ).toBeTruthy();
  });

  it('renders nothing and does not read while the projects flag is off', () => {
    flag.isEnabled = false;
    renderHarness();

    expect(queryOptions).toHaveBeenCalledWith({ enabled: false });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
