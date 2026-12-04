// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import {
  DEFAULT_PROPOSAL_EXPORT_SCOPE,
  type ProposalExportScope,
} from './proposalExportScope';
import { useExportProposalsDialogSteps } from './useExportProposalsDialogSteps';
import type { ExportProposalsRunState } from './useExportProposalsRun';

const start = vi.fn();

const IDLE_RUN: ExportProposalsRunState = {
  status: 'idle',
  isStarting: false,
  start,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useExportProposalsDialogSteps', () => {
  it.each([
    { isChoosingFields: false, choice: 'all', steps: ['options'] },
    { isChoosingFields: true, choice: 'all', steps: ['options', 'fields'] },
    { isChoosingFields: false, choice: 'selected', steps: ['options', 'pick'] },
    {
      isChoosingFields: true,
      choice: 'selected',
      steps: ['options', 'fields', 'pick'],
    },
  ] as const)(
    'walks $steps when choosing fields is $isChoosingFields and the scope is $choice',
    ({ isChoosingFields, choice, steps }) => {
      const { getSteps } = renderSteps({
        isChoosingFields,
        scope: { choice, pickedIds: new Set(['water']) },
      });
      const visited = [getSteps().step];

      while (getSteps().primaryAction.kind === 'next') {
        act(() => getSteps().goNext());
        visited.push(getSteps().step);
      }
      expect(visited).toEqual(steps);

      for (const step of [...steps].reverse()) {
        expect(getSteps().step).toBe(step);
        act(() => getSteps().goBack());
      }
      expect(getSteps().step).toBe('options');
    },
  );

  it('stays on the pick step with an error when nothing is picked, and clears it on the next pick', () => {
    const { getSteps } = renderSteps({
      scope: { choice: 'selected', pickedIds: new Set() },
    });
    act(() => getSteps().goNext());

    const action = getSteps().primaryAction;
    if (action.kind !== 'run' || action.run.status !== 'idle') {
      throw new Error('Expected an idle run action');
    }
    const { start: startFromPickStep } = action.run;
    expect(action.label).toBe('Export');
    act(() => startFromPickStep());

    expect(start).not.toHaveBeenCalled();
    expect(getSteps().step).toBe('pick');
    expect(getSteps().hasPickError).toBe(true);

    act(() => getSteps().handlePickedIdsChange(new Set(['water'])));

    expect(getSteps().hasPickError).toBe(false);
  });

  it('drops the picks and the scope when the dialog opens again after a close without an export', () => {
    const { getSteps, getScope } = renderSteps({});
    act(() => getSteps().handleOpenChange(true));
    act(() => getSteps().handleScopeChoiceChange('selected'));
    act(() => getSteps().goNext());
    act(() => getSteps().handlePickedIdsChange(new Set(['water'])));
    act(() => getSteps().handleOpenChange(false));

    expect(getScope().pickedIds.size).toBe(1);

    act(() => getSteps().handleOpenChange(true));

    expect(getScope()).toBe(DEFAULT_PROPOSAL_EXPORT_SCOPE);
    expect(getSteps().step).toBe('options');
  });
});

function renderSteps({
  isChoosingFields = false,
  scope = DEFAULT_PROPOSAL_EXPORT_SCOPE,
}: {
  isChoosingFields?: boolean;
  scope?: ProposalExportScope;
}) {
  const { result } = renderHook(
    () => {
      const [proposalScope, setProposalScope] = useState(scope);
      const steps = useExportProposalsDialogSteps({
        isChoosingFields,
        proposalScope,
        onProposalScopeChange: setProposalScope,
        run: IDLE_RUN,
      });
      return { steps, proposalScope };
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <NextIntlClientProvider locale="en" messages={en}>
          {children}
        </NextIntlClientProvider>
      ),
    },
  );

  return {
    getSteps: () => result.current.steps,
    getScope: () => result.current.proposalScope,
  };
}
