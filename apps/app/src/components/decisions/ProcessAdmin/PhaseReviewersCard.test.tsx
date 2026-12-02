// @vitest-environment jsdom
import type {
  AdminAssignableProposal,
  AdminDecisionReviewer,
  AdminEligibleReviewer,
} from '@op/common/client';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { PhaseReviewersCard } from './PhaseReviewersCard';

const { data } = vi.hoisted(() => {
  const data: {
    reviewers: AdminDecisionReviewer[];
    eligibleReviewers: AdminEligibleReviewer[];
    proposals: AdminAssignableProposal[];
  } = { reviewers: [], eligibleReviewers: [], proposals: [] };

  return { data };
});

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      listPhaseReviewAssignments: {
        useSuspenseQuery: () => [data],
      },
    },
  },
}));

vi.mock('../ReviewAssignments/ManageAssignmentsDialog', () => ({
  ManageAssignmentsDialogContent: ({
    reviewerProfileId,
    onSaved,
  }: {
    reviewerProfileId: string;
    onSaved: () => void;
  }) => (
    <div role="dialog" aria-label={`Assignments for ${reviewerProfileId}`}>
      <button type="button" onClick={onSaved}>
        Save assignments
      </button>
    </div>
  ),
}));

const reviewer = (
  id: string,
  name: string,
  assignedCount: number,
): AdminDecisionReviewer => ({
  profile: { id, name, slug: id },
  assignedCount,
  submittedCount: 0,
  draftCount: 0,
  lastSubmittedAt: null,
  assignments: [],
});

const eligible = (id: string, name: string): AdminEligibleReviewer => ({
  id,
  name,
  slug: id,
  contact: null,
});

const renderCard = (disabled = false) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <PhaseReviewersCard
        processInstanceId="instance-1"
        phaseId="review"
        disabled={disabled}
      />
    </NextIntlClientProvider>,
  );

afterEach(() => {
  cleanup();
  data.reviewers = [];
  data.eligibleReviewers = [];
  data.proposals = [];
});

describe('PhaseReviewersCard', () => {
  it('lists reviewers with their progress, including those with nothing assigned', () => {
    data.reviewers = [reviewer('ada', 'Ada', 3)];
    data.eligibleReviewers = [eligible('ada', 'Ada'), eligible('bo', 'Bo')];

    renderCard();

    expect(screen.getByText('Ada')).toBeTruthy();
    expect(screen.getByText('0 of 3 submitted')).toBeTruthy();
    expect(screen.getByText('Bo')).toBeTruthy();
    expect(screen.getByText('Nothing assigned yet')).toBeTruthy();
  });

  it('opens the assignment picker for the chosen reviewer', () => {
    data.eligibleReviewers = [eligible('ada', 'Ada'), eligible('bo', 'Bo')];

    renderCard();
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Bo' }),
    );
    fireEvent.click(
      within(screen.getByRole('menu')).getByRole('menuitem', {
        name: 'Edit assignments',
      }),
    );

    expect(
      screen.getByRole('dialog', { name: 'Assignments for bo' }),
    ).toBeTruthy();
  });

  it('keeps the reviewer’s assignments in the picker while it closes after a save', () => {
    data.eligibleReviewers = [eligible('ada', 'Ada'), eligible('bo', 'Bo')];

    renderCard();
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for Bo' }),
    );
    fireEvent.click(
      within(screen.getByRole('menu')).getByRole('menuitem', {
        name: 'Edit assignments',
      }),
    );
    const picker = screen.getByRole('dialog', { name: 'Assignments for bo' });
    fireEvent.click(
      within(picker).getByRole('button', { name: 'Save assignments' }),
    );

    expect(
      screen.getByRole('dialog', { name: 'Assignments for bo', hidden: true }),
    ).toBeTruthy();
  });

  it('offers no actions when the phase is locked', () => {
    data.eligibleReviewers = [eligible('ada', 'Ada')];

    renderCard(true);

    expect(screen.getByText('Ada')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'More actions for Ada' }),
    ).toBeNull();
  });

  it('keeps a reviewer who lost the reviewer role listed, with no actions', () => {
    data.reviewers = [reviewer('ada', 'Ada', 2)];

    renderCard();

    expect(screen.getByText('Ada')).toBeTruthy();
    expect(screen.getByText('0 of 2 submitted')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'More actions for Ada' }),
    ).toBeNull();
  });

  it('explains how reviewers appear when there are none', () => {
    renderCard();

    expect(screen.getByText('No reviewers yet')).toBeTruthy();
  });
});
