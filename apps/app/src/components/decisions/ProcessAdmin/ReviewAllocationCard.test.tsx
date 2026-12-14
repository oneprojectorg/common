// @vitest-environment jsdom
import type { PhaseRules } from '@op/api/encoders';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ReviewAllocationCard } from './ReviewAllocationCard';

const { assignments } = vi.hoisted(() => {
  const assignments: {
    submittedCounts: number[];
    requests: unknown[];
    state: 'ready' | 'loading' | 'failed';
  } = { submittedCounts: [], requests: [], state: 'ready' };

  return { assignments };
});

type AssignmentsData = { reviewers: { submittedCount: number }[] };

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      listPhaseReviewAssignments: {
        useSuspenseQuery: (
          input: unknown,
          options: { select: (data: AssignmentsData) => unknown },
        ) => {
          assignments.requests.push(input);
          if (assignments.state === 'loading') {
            throw new Promise(() => {});
          }
          if (assignments.state === 'failed') {
            throw new Error('lookup failed');
          }
          return [
            options.select({
              reviewers: assignments.submittedCounts.map((submittedCount) => ({
                submittedCount,
              })),
            }),
          ];
        },
      },
    },
  },
}));

type CardProps = ComponentProps<typeof ReviewAllocationCard>;

const renderCard = (props: Partial<CardProps> = {}) => {
  const onChange = vi.fn<(patch: PhaseRules) => void>();
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ReviewAllocationCard
        noun="proposal"
        processInstanceId="instance-1"
        phaseId="review"
        isCurrentPhase={false}
        rules={{ reviews: { submit: true } }}
        savedRules={{ reviews: { submit: true } }}
        reviewsConfig={undefined}
        disabled={false}
        onChange={onChange}
        {...props}
      />
    </NextIntlClientProvider>,
  );
  return { onChange };
};

const choose = (mode: string) => {
  fireEvent.click(
    screen.getByRole('button', { name: 'Change review allocation' }),
  );
  const dialog = screen.getByRole('dialog', { name: 'Review allocation' });
  fireEvent.click(
    within(dialog).getByRole('radio', {
      name: new RegExp(`^${mode}(?! within)`),
    }),
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
};

afterEach(() => {
  cleanup();
  assignments.submittedCounts = [];
  assignments.requests = [];
  assignments.state = 'ready';
  vi.restoreAllMocks();
});

describe('ReviewAllocationCard', () => {
  it('names every allocation choice after what the phase reviews', () => {
    renderCard({ noun: 'application' });

    fireEvent.click(
      screen.getByRole('button', { name: 'Change review allocation' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Review allocation' });

    for (const text of [
      'How should applications be assigned to review?',
      'Any reviewer can review any application.',
      'Assign applications evenly across reviewers.',
      'By application category',
      'Every reviewer in an application’s category reviews it.',
      'Each application goes to one reviewer from its category, spread evenly.',
      'You pick the reviewers for each application yourself.',
    ]) {
      expect(within(dialog).getByText(text)).toBeTruthy();
    }
  });

  it('reads a phase with no policy as open to all', () => {
    renderCard();

    expect(screen.getByText('Open to all')).toBeTruthy();
    expect(
      screen.getByText('Any reviewer can review any proposal.'),
    ).toBeTruthy();
  });

  it.each<[string, PhaseRules['reviews']]>([
    ['Divide evenly', { submit: true, policy: 'single_reviewer' }],
    ['By proposal category', { submit: true, scope: 'by_category' }],
    ['I will manually assign', { submit: true, policy: 'none' }],
  ])('reads %s back from the phase rules', (label, reviews) => {
    renderCard({ rules: { reviews }, savedRules: { reviews } });

    expect(screen.getByText(label)).toBeTruthy();
  });

  it.each([
    ['Divide evenly', 'single_reviewer'],
    ['I will manually assign', 'none'],
  ] as const)(
    'reads %s from the process settings an older decision keeps',
    (label, reviewsPolicy) => {
      renderCard({ reviewsConfig: { reviewsPolicy } });

      expect(screen.getByText(label)).toBeTruthy();
    },
  );

  it.each([
    ['Divide evenly', { policy: 'single_reviewer', scope: 'all' }],
    ['By proposal category', { policy: 'full_coverage', scope: 'by_category' }],
    ['I will manually assign', { policy: 'none', scope: 'all' }],
  ])('saves %s as its policy and scope', (mode, reviews) => {
    const { onChange } = renderCard();

    choose(mode);

    expect(onChange).toHaveBeenCalledWith({ reviews });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('saves open to all explicitly, so a process-wide policy cannot override it', () => {
    const { onChange } = renderCard({
      rules: { reviews: { policy: 'none' } },
      savedRules: { reviews: { policy: 'none' } },
    });

    choose('Open to all');

    expect(onChange).toHaveBeenCalledWith({
      reviews: { policy: 'full_coverage', scope: 'all' },
    });
  });

  it('restores the saved rules when the saved mode is chosen again', () => {
    const { onChange } = renderCard({
      rules: { reviews: { policy: 'none', scope: 'all' } },
      savedRules: { reviews: { scope: 'by_category' } },
    });

    choose('By proposal category');

    expect(onChange).toHaveBeenCalledWith({
      reviews: { policy: undefined, scope: 'by_category' },
    });
  });

  it('keeps Done off until another mode is picked, and Cancel changes nothing', () => {
    const { onChange } = renderCard();

    fireEvent.click(
      screen.getByRole('button', { name: 'Change review allocation' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Review allocation' });
    expect(
      within(dialog)
        .getByRole('button', { name: 'Done' })
        .hasAttribute('disabled'),
    ).toBe(true);
    fireEvent.click(
      within(dialog).getByRole('radio', { name: /^Divide evenly(?! within)/ }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('cannot be changed when the phase is locked', () => {
    renderCard({ disabled: true });

    expect(
      screen
        .getByRole('button', { name: 'Change review allocation' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('does not look up reviews on a phase that is not current', () => {
    const { onChange } = renderCard();

    choose('Divide evenly');

    expect(assignments.requests).toEqual([]);
    expect(onChange).toHaveBeenCalled();
  });

  it('changes the current phase without asking while no review is finished', () => {
    assignments.submittedCounts = [0, 0];
    const { onChange } = renderCard({ isCurrentPhase: true });

    choose('Divide evenly');

    expect(assignments.requests).toEqual([
      { processInstanceId: 'instance-1', phaseId: 'review' },
    ]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onChange).toHaveBeenCalled();
  });

  it('asks before changing the mode once a review is finished, and keeps it on Keep', () => {
    assignments.submittedCounts = [0, 1];
    const { onChange } = renderCard({ isCurrentPhase: true });

    choose('Divide evenly');
    const confirm = screen.getByRole('alertdialog', {
      name: 'Reviews have already started',
    });
    expect(
      within(confirm).getByText(/Someone has already finished a review/),
    ).toBeTruthy();
    fireEvent.click(
      within(confirm).getByRole('button', { name: 'Keep it as it is' }),
    );

    expect(onChange).not.toHaveBeenCalled();
  });

  it('goes back to the saved mode without asking once a review is finished', () => {
    assignments.submittedCounts = [1];
    const { onChange } = renderCard({
      isCurrentPhase: true,
      rules: { reviews: { submit: true, policy: 'single_reviewer' } },
    });

    choose('Open to all');

    expect(screen.queryAllByRole('alertdialog')).toHaveLength(0);
    expect(onChange).toHaveBeenCalledWith({
      reviews: { policy: undefined, scope: undefined },
    });
  });

  it('shows one reviewer per category as its own mode, and switches it to everyone in the category', () => {
    const rules = {
      reviews: {
        submit: true,
        policy: 'single_reviewer',
        scope: 'by_category',
      },
    } satisfies PhaseRules;
    const { onChange } = renderCard({ rules, savedRules: rules });

    expect(screen.getByText('Divide evenly within categories')).toBeTruthy();
    choose('By proposal category');

    expect(onChange).toHaveBeenCalledWith({
      reviews: { policy: 'full_coverage', scope: 'by_category' },
    });
  });

  it('keeps the mode locked while it checks for finished reviews', () => {
    assignments.state = 'loading';
    renderCard({ isCurrentPhase: true });

    expect(
      screen
        .getByRole('button', { name: 'Change review allocation' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('asks before changing the mode when it cannot check for finished reviews', () => {
    assignments.state = 'failed';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { onChange } = renderCard({ isCurrentPhase: true });

    choose('Divide evenly');

    expect(
      screen.getByRole('alertdialog', { name: 'Reviews may have started' }),
    ).toBeTruthy();
    expect(
      screen.getByText(/Couldn’t check whether anyone has finished a review/),
    ).toBeTruthy();
    expect(
      screen.queryByText(/Someone has already finished a review/),
    ).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('changes the mode once a finished review is confirmed', () => {
    assignments.submittedCounts = [1];
    const { onChange } = renderCard({ isCurrentPhase: true });

    choose('Divide evenly');
    fireEvent.click(screen.getByRole('button', { name: 'Change it anyway' }));

    expect(onChange).toHaveBeenCalledWith({
      reviews: { policy: 'single_reviewer', scope: 'all' },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
