// @vitest-environment jsdom
import type { PhaseRules } from '@op/api/encoders';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { PaperBallotsPhaseSetting } from './PaperBallotsPhaseSetting';

const flags = vi.hoisted(() => ({ paperBallots: true }));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) =>
    key === 'paper-ballots' && flags.paperBallots,
}));

const onVotingChange = vi.fn();

const renderSetting = (rules: PhaseRules | undefined, hasLaterVote = false) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <PaperBallotsPhaseSetting
        rules={rules}
        hasLaterVote={hasLaterVote}
        onVotingChange={onVotingChange}
      />
    </NextIntlClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  flags.paperBallots = true;
});

describe('PaperBallotsPhaseSetting', () => {
  it('turns paper ballots on and keeps the other voting rules', () => {
    renderSetting({ voting: { submit: true, maxVotesPerMember: 3 } });

    const setting = screen.getByRole('switch', { name: 'Paper ballots' });
    expect(setting.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(setting);

    expect(onVotingChange).toHaveBeenCalledWith({
      submit: true,
      maxVotesPerMember: 3,
      externalBallots: true,
    });
  });

  it('turns paper ballots off by removing the rule', () => {
    renderSetting({ voting: { submit: true, externalBallots: true } });

    const setting = screen.getByRole('switch', { name: 'Paper ballots' });
    expect(setting.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(setting);

    expect(onVotingChange).toHaveBeenCalledWith({
      submit: true,
      externalBallots: undefined,
    });
  });

  it('renders nothing while the flag is off', () => {
    flags.paperBallots = false;

    const { container } = renderSetting({ voting: { submit: true } });

    expect(container.textContent).toBe('');
  });

  it('offers paper ballots on a phase that takes no votes when a later phase does', () => {
    renderSetting({ proposals: { submit: true } }, true);

    fireEvent.click(screen.getByRole('switch', { name: 'Paper ballots' }));

    expect(onVotingChange).toHaveBeenCalledWith({ externalBallots: true });
  });

  it('renders nothing on a phase with no vote in it or after it', () => {
    const { container } = renderSetting({ proposals: { submit: true } });

    expect(container.textContent).toBe('');
  });
});
