// @vitest-environment jsdom
import type { DecisionAccess } from '@op/api/encoders';
import type { Proposal } from '@op/common/client';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps, MouseEventHandler, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { VotingBallotProvider } from './VotingBallotProvider';
import { VotingProposalCard } from './VotingProposalCard';

const voteStatus = vi.hoisted(() => ({
  current: {
    hasVoted: false,
    votingConfiguration: { allowDecisions: true, isReadOnly: false },
  },
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      getVotingStatus: { useQuery: () => ({ data: voteStatus.current }) },
      getInstance: { useQuery: () => ({ data: undefined }) },
    },
    customForm: {
      getForProfile: { useQuery: () => ({ data: undefined }) },
      submit: { useMutation: () => ({ isPending: false }) },
    },
    useUtils: () => ({}),
  },
}));
vi.mock('@/utils/UserProvider', () => ({ useUser: () => ({ user: null }) }));
vi.mock('./ProposalSheet/proposalSheetState', () => ({
  useOpenProposalInSheet: () => () => undefined,
}));
vi.mock('./VotingIntroDialog', () => ({ VotingIntroDialog: () => null }));
vi.mock('./VoteSubmissionModal', () => ({ VoteSubmissionModal: () => null }));
vi.mock('./VoteSuccessModal', () => ({ VoteSuccessModal: () => null }));
vi.mock('./ProposalCard', () => ({
  ProposalCardMenu: () => null,
  ProposalCardView: ({
    proposal,
    onClick,
    onTitleClick,
    aside,
    ...aria
  }: {
    proposal: Proposal;
    onClick?: () => void;
    onTitleClick?: MouseEventHandler<HTMLAnchorElement>;
    aside?: ReactNode;
    role?: string;
    'aria-pressed'?: boolean;
  }) => (
    <div
      role={aria.role}
      aria-pressed={aria['aria-pressed']}
      aria-label={proposal.profile?.name ?? undefined}
      onClick={onClick}
    >
      <a href="#proposal" onClick={onTitleClick}>
        Read {proposal.profile?.name}
      </a>
      {aside}
    </div>
  ),
}));

// Only the fields the card reads; the full Proposal is an API row.
const proposal = (id: string, title: string): Proposal =>
  ({
    id,
    profileId: `profile-${id}`,
    status: 'submitted',
    profile: { name: title },
    proposalData: { title },
  }) as unknown as Proposal;

const proposals = [proposal('garden', 'Garden'), proposal('mural', 'Mural')];

const voter: DecisionAccess = {
  delete: false,
  update: false,
  read: true,
  create: false,
  admin: false,
  inviteMembers: false,
  review: false,
  submitProposals: false,
  vote: true,
  developProposals: false,
};

const Cards = () =>
  proposals.map((item) => (
    <VotingProposalCard key={item.id} proposal={item} href={`/${item.id}`} />
  ));

const Ballot = ({
  children,
  ...props
}: Partial<ComponentProps<typeof VotingBallotProvider>>) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    <VotingBallotProvider instanceId="instance" permissions={voter} {...props}>
      {children}
    </VotingBallotProvider>
  </NextIntlClientProvider>
);

afterEach(() => {
  cleanup();
  voteStatus.current = {
    hasVoted: false,
    votingConfiguration: { allowDecisions: true, isReadOnly: false },
  };
});

describe('VotingBallotProvider', () => {
  it('keeps the selection when one view of the cards replaces another', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Ballot>
        <section key="grid">
          <Cards />
        </section>
      </Ballot>,
    );

    await user.click(screen.getByRole('button', { name: 'Garden' }));
    expect(screen.getByText('1 proposal')).toBeTruthy();

    rerender(
      <Ballot>
        <ul key="map">
          <Cards />
        </ul>
      </Ballot>,
    );

    expect(
      screen
        .getByRole('button', { name: 'Garden' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      screen
        .getByRole('button', { name: 'Mural' })
        .getAttribute('aria-pressed'),
    ).toBe('false');
    expect(screen.getByText('1 proposal')).toBeTruthy();
  });

  it('keeps a floating control above the submit bar, and shows it without one', () => {
    const viewSwitch = <button type="button">List</button>;
    const { unmount } = render(<Ballot aboveBar={viewSwitch} />);

    const submit = screen.getByRole('button', { name: 'Submit my votes' });
    const list = screen.getByRole('button', { name: 'List' });
    expect(
      list.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(list.parentElement?.contains(submit)).toBe(true);

    unmount();
    voteStatus.current = { ...voteStatus.current, hasVoted: true };
    render(<Ballot aboveBar={viewSwitch} />);

    expect(screen.getByRole('button', { name: 'List' })).toBeTruthy();
  });

  it('opens the proposal from its title without voting for it', async () => {
    const user = userEvent.setup();
    render(
      <Ballot>
        <Cards />
      </Ballot>,
    );

    await user.click(screen.getByRole('link', { name: 'Read Garden' }));

    expect(
      screen
        .getByRole('button', { name: 'Garden' })
        .getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('offers no ballot when the server marks the voting read-only', () => {
    voteStatus.current = {
      ...voteStatus.current,
      votingConfiguration: { allowDecisions: true, isReadOnly: true },
    };
    render(
      <Ballot>
        <Cards />
      </Ballot>,
    );

    expect(screen.queryByRole('button', { name: 'Garden' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Submit my votes' }),
    ).toBeNull();
  });

  it('offers no ballot to a voter who has voted', () => {
    voteStatus.current = { ...voteStatus.current, hasVoted: true };
    render(
      <Ballot votedProposalIds={['garden']}>
        <Cards />
      </Ballot>,
    );

    expect(screen.queryByRole('button', { name: 'Garden' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Submit my votes' }),
    ).toBeNull();
  });
});
