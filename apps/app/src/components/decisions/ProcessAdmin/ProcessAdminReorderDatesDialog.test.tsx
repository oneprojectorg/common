// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ReorderDatesDialog } from './ProcessAdminReorderDatesDialog';
import type { PendingReorder, StoredPhase } from './phaseReorderPlan';

const at = (date: string) => `${date}T12:00:00.000Z`;

const review: StoredPhase = {
  id: 'row-review',
  slug: 'bbbb2222',
  phaseId: 'review',
  name: 'Review',
  startDate: at('2026-03-11'),
  endDate: at('2026-03-15'),
};
const vote: StoredPhase = {
  id: 'row-vote',
  slug: 'cccc3333',
  phaseId: 'vote',
  name: 'Vote',
  startDate: at('2026-03-16'),
  endDate: at('2026-03-30'),
};

const pending: PendingReorder = {
  moved: vote,
  ordered: [vote, review],
  reflowed: [vote, review],
  scheduleKey: '',
  shifts: [
    {
      phase: vote,
      from: { startDate: at('2026-03-16'), endDate: at('2026-03-30') },
      to: { startDate: at('2026-03-11'), endDate: at('2026-03-25') },
    },
    {
      phase: review,
      from: { startDate: at('2026-03-11'), endDate: at('2026-03-15') },
      to: { startDate: at('2026-03-26'), endDate: at('2026-03-30') },
    },
  ],
  unchanged: 2,
};

const renderDialog = () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ReorderDatesDialog
        isOpen
        pending={pending}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </NextIntlClientProvider>,
  );
  return { onConfirm, onCancel };
};

afterEach(cleanup);

describe('ReorderDatesDialog', () => {
  it('names the moved phase and lists each shift from its old to its new range', () => {
    renderDialog();

    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Moving Vote shifts phase dates');
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringMatching(
        /^Vote.*Mar 16 - Mar 30.*changes to.*Mar 11 - Mar 25$/,
      ),
      expect.stringMatching(
        /^Review.*Mar 11 - Mar 15.*changes to.*Mar 26 - Mar 30$/,
      ),
    ]);
    expect(
      within(dialog).getByText('2 other phases keep their dates.'),
    ).toBeTruthy();
  });

  it('calls its handlers from Keep current order and Update dates', async () => {
    const user = userEvent.setup();
    const { onConfirm, onCancel } = renderDialog();

    await user.click(
      screen.getByRole('button', { name: 'Keep current order' }),
    );
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Update dates' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
