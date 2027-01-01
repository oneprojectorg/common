// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { type ComponentType, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { PromoteOnboardingFlow } from './PromoteOnboardingFlow';
import { useOnboardingFormStore } from './useOnboardingFormStore';

const allowsAnonymity = { config: { allowAnonymousParticipation: true } };

const { state, setVisibility, requestedInstanceIds } = vi.hoisted(() => ({
  state: { status: 200, params: '' },
  setVisibility: vi.fn(),
  requestedInstanceIds: [] as string[],
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams(state.params),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({}),
    account: {
      updateUserProfile: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    },
    decision: {
      setProcessVisibility: {
        useMutation: () => ({ mutateAsync: setVisibility }),
      },
      getDecisionBySlug: {
        useSuspenseQuery: () => {
          if (state.status !== 200) {
            throw Object.assign(new Error('Decision lookup failed'), {
              data: { httpStatus: state.status },
            });
          }
          return [
            {
              processInstance: {
                id: 'instance-from-slug',
                instanceData: allowsAnonymity,
              },
            },
          ];
        },
      },
      getInstance: {
        useSuspenseQuery: ({ instanceId }: { instanceId: string }) => {
          requestedInstanceIds.push(instanceId);
          return [{ id: instanceId, instanceData: allowsAnonymity }];
        },
      },
    },
  },
}));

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

vi.mock('./ToSAcceptanceScreen', () => ({
  ToSAcceptanceScreen: ({ onAccept }: { onAccept: () => void }) => (
    <button type="button" onClick={onAccept}>
      accept terms
    </button>
  ),
  validator: {},
}));

vi.mock('../MultiStepForm', () => ({
  MultiStepForm: ({ steps }: { steps: ComponentType[] }) => (
    <>
      {steps.map((Step, index) => (
        <Step key={index} />
      ))}
    </>
  ),
}));

const renderFlow = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <PromoteOnboardingFlow hasHydrated />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  state.status = 200;
  state.params = new URLSearchParams({
    redirect: '/en/decisions/a-decision',
  }).toString();
  setVisibility.mockReset();
  setVisibility.mockResolvedValue({ isAnonymous: true, participantNumber: 1 });
  requestedInstanceIds.length = 0;
});

afterEach(cleanup);

describe('PromoteOnboardingFlow', () => {
  it.each([404, 429, 500])(
    'falls back to the personal details step when the decision lookup fails with %i',
    async (status) => {
      state.status = status;

      renderFlow();

      expect(await screen.findByText('personal details step')).toBeTruthy();
      expect(setVisibility).not.toHaveBeenCalled();
    },
  );

  it('keeps the visitor anonymous in the process as soon as onboarding opens', async () => {
    renderFlow();

    expect(await screen.findByText('visibility step')).toBeTruthy();
    await waitFor(() =>
      expect(setVisibility).toHaveBeenCalledWith({
        processInstanceId: 'instance-from-slug',
        isAnonymous: true,
      }),
    );
  });

  it('sends the shown-name choice after the opening anonymity call settles', async () => {
    let settleOpening: (value: unknown) => void = () => {};
    setVisibility.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settleOpening = resolve;
        }),
    );
    useOnboardingFormStore.setState({
      personalDetails: { mode: 'name', fullName: 'Ada Lovelace' },
    });

    renderFlow();
    await waitFor(() => expect(setVisibility).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByText('accept terms'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(setVisibility).toHaveBeenCalledTimes(1);
    settleOpening({ isAnonymous: true, participantNumber: 1 });
    await waitFor(() =>
      expect(setVisibility).toHaveBeenLastCalledWith({
        processInstanceId: 'instance-from-slug',
        isAnonymous: false,
      }),
    );
  });

  it('waits for every opening anonymity call when the effect runs twice', async () => {
    let settleFirst: (value: unknown) => void = () => {};
    setVisibility.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settleFirst = resolve;
        }),
    );
    useOnboardingFormStore.setState({
      personalDetails: { mode: 'name', fullName: 'Ada Lovelace' },
    });

    render(
      <StrictMode>
        <NextIntlClientProvider locale="en" messages={en}>
          <PromoteOnboardingFlow hasHydrated />
        </NextIntlClientProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(setVisibility).toHaveBeenCalledTimes(2));
    fireEvent.click((await screen.findAllByText('accept terms'))[0]!);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(setVisibility).toHaveBeenCalledTimes(2);
    settleFirst({ isAnonymous: true, participantNumber: 1 });
    await waitFor(() =>
      expect(setVisibility).toHaveBeenLastCalledWith({
        processInstanceId: 'instance-from-slug',
        isAnonymous: false,
      }),
    );
  });

  it('reads the decision from the decision parameter before the redirect path', async () => {
    const instanceId = '3f6b8f6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
    state.params = new URLSearchParams({
      decision: instanceId,
      redirect: '/en/somewhere-else',
    }).toString();

    renderFlow();

    expect(await screen.findByText('visibility step')).toBeTruthy();
    expect(requestedInstanceIds).toContain(instanceId);
    await waitFor(() =>
      expect(setVisibility).toHaveBeenCalledWith({
        processInstanceId: instanceId,
        isAnonymous: true,
      }),
    );
  });
});
