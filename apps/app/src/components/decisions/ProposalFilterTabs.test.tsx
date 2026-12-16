// @vitest-environment jsdom
import { ProposalFilter } from '@op/api/encoders';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import {
  type ProposalFilterExtraTab,
  ProposalFilterTabs,
} from './ProposalFilterTabs';
import type { ProposalFilterItem } from './proposalFilterQuery';

const items: ProposalFilterItem[] = [
  { id: ProposalFilter.ALL, label: 'All proposals' },
  { id: ProposalFilter.MY_PROPOSALS, label: 'My submissions' },
];

const onValueChange = vi.fn();
const onSelectedChange = vi.fn();

const renderTabs = (extraTab?: Pick<ProposalFilterExtraTab, 'isSelected'>) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <ProposalFilterTabs
        items={items}
        value={ProposalFilter.ALL}
        onValueChange={onValueChange}
        renderBar={(tabList) => (
          <div>
            {tabList}
            <p>toolbar</p>
          </div>
        )}
        extraTab={
          extraTab && {
            id: 'paper-ballots',
            label: 'Paper ballots',
            panel: <p>printed batches</p>,
            onSelectedChange,
            ...extraTab,
          }
        }
      >
        <p>proposal list</p>
      </ProposalFilterTabs>
    </NextIntlClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ProposalFilterTabs', () => {
  it('shows only the filter tabs and the list when no extra tab is given', () => {
    renderTabs();

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'All proposals',
      'My submissions',
    ]);
    expect(screen.getByText('proposal list')).toBeTruthy();
    expect(screen.getByText('toolbar')).toBeTruthy();
  });

  it('adds the extra tab after the filter tabs and keeps the list while it is not selected', () => {
    renderTabs({ isSelected: false });

    expect(screen.getAllByRole('tab').at(-1)?.textContent).toBe(
      'Paper ballots',
    );
    expect(screen.getByText('proposal list')).toBeTruthy();
    expect(screen.queryByText('printed batches')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Paper ballots' }));

    expect(onSelectedChange).toHaveBeenCalledWith(true);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('shows the panel of the selected extra tab in place of the list, and leaves it for a filter tab', () => {
    renderTabs({ isSelected: true });

    expect(
      screen.getByRole('tab', { name: 'Paper ballots' }).ariaSelected,
    ).toBe('true');
    expect(screen.getByText('printed batches')).toBeTruthy();
    expect(screen.queryByText('proposal list')).toBeNull();
    expect(screen.queryByText('toolbar')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'All proposals' }));

    expect(onSelectedChange).toHaveBeenCalledWith(false);
    expect(onValueChange).toHaveBeenCalledWith(ProposalFilter.ALL);
  });
});
