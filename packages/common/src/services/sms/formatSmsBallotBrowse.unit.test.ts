import { describe, expect, it } from 'vitest';

import {
  formatSmsBallotPageHeading,
  formatSmsBallotScope,
  formatSmsProposalNotOnBallot,
  formatSmsRegisterFirst,
  formatSmsBallotUnavailable,
  formatSmsBrowseEnd,
  formatSmsBrowseLastFooter,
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
        locale: 'en',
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
        locale: 'en',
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
        locale: 'en',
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
        locale: 'en',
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
    expect(
      formatSmsRegisterFirst({ decisionName: 'Park Funding', locale: 'en' }),
    ).toBe(
      'Text VOTE to register for Park Funding before browsing its proposals.',
    );
  });

  it('given a code that is not on the ballot, then the text repeats the code and points at PROPOSALS', () => {
    expect(formatSmsProposalNotOnBallot({ code: 999, locale: 'en' })).toBe(
      'No proposal with number 999 is on your ballot. Text PROPOSALS to browse the ballot.',
    );
  });

  it('given the shared number, then the PROPOSALS hint carries the decision slug', () => {
    expect(
      formatSmsProposalNotOnBallot({
        code: 999,
        slug: 'park-funding',
        locale: 'en',
      }),
    ).toBe(
      'No proposal with number 999 is on your ballot. Text PROPOSALS park-funding to browse the ballot.',
    );
  });

  it('given a decision the member cannot read, then the text points at SHOW', () => {
    expect(formatSmsBallotUnavailable('en')).toBe(
      'That decision is not available to you. Text SHOW to list your decisions.',
    );
  });
});

describe('browse footers', () => {
  it('then the last page and the end of the browse both name picking as the next step', () => {
    expect(formatSmsBrowseLastFooter('en')).toBe(
      "Text a proposal's number to add it to your ballot, or INFO and a number for details.",
    );
    expect(formatSmsBrowseEnd('en')).toBe(
      "That was the last page. Text a proposal's number to add it, or PROPOSALS to start again.",
    );
  });
});

describe('formatSmsRegisterFirst on the shared number', () => {
  it('given the slug the member typed, then the text tells them to text VOTE with it', () => {
    expect(
      formatSmsRegisterFirst({
        decisionName: 'Park Funding',
        slug: 'park-funding',
        locale: 'en',
      }),
    ).toBe(
      'Text VOTE park-funding to register for Park Funding before browsing its proposals.',
    );
  });
});
