import { describe, expect, it } from 'vitest';

import {
  SMS_BALLOT_UNAVAILABLE_MESSAGE,
  SMS_BROWSE_END_MESSAGE,
  SMS_BROWSE_LAST_FOOTER,
  formatSmsBallotPageHeading,
  formatSmsBallotScope,
  formatSmsProposalNotOnBallot,
  formatSmsRegisterFirst,
} from './formatSmsBallotBrowse';
import { formatSmsProposalPage } from './formatSmsProposals';

describe('formatSmsBallotPageHeading', () => {
  it('given the first page, then the heading names the scope, the total and how many follow', () => {
    expect(
      formatSmsBallotPageHeading({
        scope: 'District 5',
        total: 35,
        count: 5,
        continued: false,
      }),
    ).toBe('District 5 has 35 proposals. First 5:');
  });

  it('given a later page, then the heading only counts what follows', () => {
    expect(
      formatSmsBallotPageHeading({
        scope: 'District 5',
        total: 35,
        count: 3,
        continued: true,
      }),
    ).toBe('Next 3:');
  });

  it('given one proposal in total, then the noun is singular', () => {
    expect(
      formatSmsBallotPageHeading({
        scope: 'Park Funding',
        total: 1,
        count: 1,
        continued: false,
      }),
    ).toBe('Park Funding has 1 proposal. First 1:');
  });
});

describe('formatSmsBallotScope', () => {
  it('given a district, then the scope is the district; without one it is the decision name', () => {
    expect(
      formatSmsBallotScope({ termLabel: 'District 5', decisionName: 'Park' }),
    ).toBe('District 5');
    expect(
      formatSmsBallotScope({ termLabel: null, decisionName: 'Park' }),
    ).toBe('Park');
  });
});

describe('a browse page', () => {
  it('given a heading and a footer, then the page carries both around the coded lines', () => {
    expect(
      formatSmsProposalPage({
        items: [
          { code: 214, title: 'Fifth Ave crosswalk lighting', cost: '$85,000' },
        ],
        hasMore: true,
        heading: 'District 5 has 35 proposals. First 1:',
        footer:
          "Text a proposal's number to add it to your ballot. Reply MORE for the next 5, or INFO and a number for details.",
      }),
    ).toEqual([
      "District 5 has 35 proposals. First 1:\n214 Fifth Ave crosswalk lighting ($85,000)\nText a proposal's number to add it to your ballot. Reply MORE for the next 5, or INFO and a number for details.",
    ]);
  });
});

describe('browse refusals', () => {
  it('given a member who must register first, then the text names the decision and VOTE', () => {
    expect(formatSmsRegisterFirst('Park Funding')).toBe(
      'Text VOTE to register for Park Funding before browsing its proposals.',
    );
  });

  it('given a code that is not on the ballot, then the text repeats the code and points at PROPOSALS', () => {
    expect(formatSmsProposalNotOnBallot(999)).toBe(
      'No proposal with number 999 is on your ballot. Text PROPOSALS to browse the ballot.',
    );
  });

  it('given the shared number, then the PROPOSALS hint carries the decision slug', () => {
    expect(formatSmsProposalNotOnBallot(999, 'park-funding')).toBe(
      'No proposal with number 999 is on your ballot. Text PROPOSALS park-funding to browse the ballot.',
    );
  });

  it('given a decision the member cannot read, then the text points at SHOW', () => {
    expect(SMS_BALLOT_UNAVAILABLE_MESSAGE).toBe(
      'That decision is not available to you. Text SHOW to list your decisions.',
    );
  });
});

describe('browse footers', () => {
  it('then the last page and the end of the browse both name picking as the next step', () => {
    expect(SMS_BROWSE_LAST_FOOTER).toBe(
      "Text a proposal's number to add it to your ballot, or INFO and a number for details.",
    );
    expect(SMS_BROWSE_END_MESSAGE).toBe(
      "That was the last page. Text a proposal's number to add it, or PROPOSALS to start again.",
    );
  });
});

describe('formatSmsRegisterFirst on the shared number', () => {
  it('given the slug the member typed, then the text tells them to text VOTE with it', () => {
    expect(formatSmsRegisterFirst('Park Funding', 'park-funding')).toBe(
      'Text VOTE park-funding to register for Park Funding before browsing its proposals.',
    );
  });
});
