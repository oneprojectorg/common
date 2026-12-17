// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { PromoteOnboardingFlow } from './PromoteOnboardingFlow';

const { decisionLookup } = vi.hoisted(() => ({
  decisionLookup: { status: 500 },
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () =>
    new URLSearchParams({ redirect: '/en/decisions/a-decision' }),
}));

vi.mock('@op/api/client', () => {
  const mutation = { useMutation: () => ({ mutateAsync: vi.fn() }) };
  return {
    trpc: {
      useUtils: () => ({}),
      account: { updateUserProfile: mutation },
      decision: {
        setProcessVisibility: mutation,
        getDecisionBySlug: {
          useSuspenseQuery: () => {
            throw Object.assign(new Error('Decision lookup failed'), {
              data: { httpStatus: decisionLookup.status },
            });
          },
        },
      },
    },
  };
});

vi.mock('@/hooks/useCompleteOnboarding', () => ({
  useCompleteOnboarding: () => vi.fn(),
}));

vi.mock('../Portal', () => ({ Portal: () => null }));

vi.mock('./PersonalDetailsForm', () => ({
  PersonalDetailsForm: () => <p>personal details step</p>,
  validator: {},
}));

vi.mock('./VisibilityStep', () => ({
  VisibilityStep: () => <p>visibility step</p>,
  validator: {},
}));

vi.mock('../MultiStepForm', () => ({
  MultiStepForm: ({ steps }: { steps: ComponentType[] }) => {
    const FirstStep = steps[0];
    return FirstStep ? <FirstStep /> : null;
  },
}));

afterEach(cleanup);

describe('PromoteOnboardingFlow', () => {
  it.each([404, 429, 500])(
    'falls back to the personal details step when the decision lookup fails with %i',
    async (status) => {
      decisionLookup.status = status;

      render(
        <NextIntlClientProvider locale="en" messages={en}>
          <PromoteOnboardingFlow hasHydrated />
        </NextIntlClientProvider>,
      );

      expect(await screen.findByText('personal details step')).toBeTruthy();
    },
  );
});
