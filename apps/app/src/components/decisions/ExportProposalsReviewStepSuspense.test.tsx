// @vitest-environment jsdom
import { Dialog, DialogContent } from '@op/sense/Dialog';
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { ExportProposalsReviewStepSuspense } from './ExportProposalsReviewStepSuspense';
import {
  DEFAULT_PROPOSAL_EXPORT_SCOPE,
  type ProposalExportScope,
} from './exportPickSelection';
import type { ExportProposalsRunState } from './useExportProposalsRun';

vi.mock('./useListedProposalExportFields', () => ({
  useListedProposalExportFields: () => [
    { key: 'title', label: 'Title', locked: true },
    { key: 'description', label: 'Description', locked: false },
    { key: 'budget', label: 'Budget', locked: false },
  ],
}));

const IDLE_RUN: ExportProposalsRunState = {
  status: 'idle',
  isStarting: false,
  start: () => {},
};

afterEach(cleanup);

describe('ExportProposalsReviewStepSuspense', () => {
  it('reads all proposals and all fields, with no Include row when the dialog offers no extras', () => {
    renderReviewStep({});

    expect(getRow('Proposals').textContent).toContain('All 12 proposals');
    expect(getRow('Proposal details').textContent).toContain('All 3 fields');
    expect(screen.queryByRole('list', { name: 'Chosen fields' })).toBeNull();
    expect(screen.queryByText('Include')).toBeNull();
  });

  it('reads the picked count and names each chosen field', () => {
    renderReviewStep({
      proposalScope: { choice: 'selected', pickedIds: new Set(['a', 'b']) },
      isChoosingFields: true,
      chosenFieldKeys: new Set(['description']),
    });

    expect(getRow('Proposals').textContent).toContain('2 proposals picked');
    expect(getRow('Proposal details').textContent).toContain('2 of 3 fields');
    const chosenFields = screen.getByRole('list', { name: 'Chosen fields' });
    expect(
      within(chosenFields)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Title', 'Description']);
  });

  it('joins the included extras, and reads proposals only when none is included', () => {
    renderReviewStep({
      includedExtraLabels: ['Contributing proposals', 'Reviews'],
    });
    expect(getRow('Include').textContent).toContain(
      'Contributing proposals, Reviews',
    );

    cleanup();
    renderReviewStep({ includedExtraLabels: [] });
    expect(getRow('Include').textContent).toContain('Proposals only');
  });
});

function getRow(title: string) {
  const row = screen.getByText(title).closest('[role="listitem"]');
  if (!(row instanceof HTMLElement)) {
    throw new Error(`No review row titled ${title}`);
  }
  return row;
}

function renderReviewStep({
  proposalScope = DEFAULT_PROPOSAL_EXPORT_SCOPE,
  isChoosingFields = false,
  chosenFieldKeys = new Set(),
  includedExtraLabels,
}: {
  proposalScope?: ProposalExportScope;
  isChoosingFields?: boolean;
  chosenFieldKeys?: ReadonlySet<string>;
  includedExtraLabels?: readonly string[];
}) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Dialog open>
        <DialogContent>
          <ExportProposalsReviewStepSuspense
            processInstanceId="instance-1"
            phaseId="phase-1"
            run={IDLE_RUN}
            proposalCount={12}
            proposalScope={proposalScope}
            isChoosingFields={isChoosingFields}
            chosenFieldKeys={chosenFieldKeys}
            includedExtraLabels={includedExtraLabels}
            onBack={() => {}}
            primaryAction={null}
          />
        </DialogContent>
      </Dialog>
    </NextIntlClientProvider>,
  );
}
