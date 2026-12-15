import { describe, expect, it } from 'vitest';

import {
  formatSmsBallot,
  formatSmsBallotAlreadySubmitted,
  formatSmsBallotEmptySubmit,
  formatSmsBallotRefused,
  formatSmsBallotSubmitted,
  formatSmsNotOnYourBallot,
  formatSmsPickDuplicate,
  formatSmsPickMoved,
  formatSmsPickOverBudget,
  formatSmsPickRemoved,
  formatSmsPicksAdded,
} from './formatSmsBallot';

describe('formatSmsPicksAdded', () => {
  it('given the first pick under a budget, then the text names the pick, what is left and the next steps', () => {
    expect(
      formatSmsPicksAdded({
        picks: [
          {
            position: 1,
            code: 101,
            title: 'Fifth Ave crosswalk lighting',
            cost: '$85,000',
          },
        ],
        remaining: '$915,000',
        firstPick: true,
        locale: 'en',
      }),
    ).toEqual([
      [
        'Pick 1: "Fifth Ave crosswalk lighting" ($85,000).',
        '$915,000 left.',
        'To add another pick, text its number. Text PROPOSALS to browse, LIST to see your ballot, or DONE to review.',
      ].join('\n'),
    ]);
  });

  it('given two picks added in one text to a ballot that already had one, then both are numbered and a short review hint follows', () => {
    expect(
      formatSmsPicksAdded({
        picks: [
          {
            position: 2,
            code: 102,
            title: 'Linden rec center evening hours',
            cost: '$240,000',
          },
          {
            position: 3,
            code: 103,
            title: 'Neighborhood tree planting',
            cost: '$150,000',
          },
        ],
        remaining: '$525,000',
        firstPick: false,
        locale: 'en',
      }),
    ).toEqual([
      [
        'Pick 2: "Linden rec center evening hours" ($240,000).',
        'Pick 3: "Neighborhood tree planting" ($150,000).',
        '$525,000 left.',
        'Text another number, PROPOSALS to browse, or DONE to review.',
      ].join('\n'),
    ]);
  });

  it('given no budget cap, then no amount is said to be left', () => {
    expect(
      formatSmsPicksAdded({
        picks: [{ position: 1, code: 106, title: 'Tree planting', cost: null }],
        remaining: null,
        firstPick: false,
        locale: 'en',
      }),
    ).toEqual([
      'Pick 1: "Tree planting".\nText another number, PROPOSALS to browse, or DONE to review.',
    ]);
  });
});

describe('formatSmsPickOverBudget', () => {
  it('given a pick that does not fit, then the text says what it costs, what is left and how to make room', () => {
    expect(
      formatSmsPickOverBudget({
        title: 'Main St resurfacing',
        cost: '$600,000',
        remaining: '$525,000',
        locale: 'en',
      }),
    ).toEqual([
      [
        '"Main St resurfacing" costs $600,000. You have $525,000 left.',
        'Reply REMOVE plus a number to make room, or pick a smaller project.',
      ].join('\n'),
    ]);
  });
});

describe('formatSmsBallot', () => {
  const picks = [
    {
      position: 1,
      code: 101,
      title: 'Fifth Ave crosswalk lighting',
      cost: '$85,000',
    },
    {
      position: 2,
      code: 102,
      title: 'Linden rec center evening hours',
      cost: '$240,000',
    },
    {
      position: 3,
      code: 103,
      title: 'Neighborhood tree planting',
      cost: '$150,000',
    },
  ];

  it('given DONE, then the ballot is listed in rank order with totals, the ranking note and the SUBMIT prompt', () => {
    expect(
      formatSmsBallot({
        scope: 'District 5',
        picks,
        allocated: '$475,000',
        unspent: '$525,000',
        review: true,
        locale: 'en',
      }),
    ).toEqual([
      [
        'Your District 5 ballot:',
        '1. 101 Fifth Ave crosswalk lighting $85,000.',
        '2. 102 Linden rec center evening hours $240,000.',
        '3. 103 Neighborhood tree planting $150,000.',
        '$475,000 allocated, $525,000 unspent.',
        "Your order is your ranking: if a pick can't be funded, your support moves to your next choice.",
        'Reply SUBMIT to cast your ballot.',
      ].join('\n'),
    ]);
  });

  it('given LIST, then the ballot is listed with totals and the next-steps footer', () => {
    expect(
      formatSmsBallot({
        scope: 'Park Funding',
        picks: picks.slice(0, 1),
        allocated: '$85,000',
        unspent: '$915,000',
        review: false,
        locale: 'en',
      }),
    ).toEqual([
      'Your Park Funding ballot:\n1. 101 Fifth Ave crosswalk lighting $85,000.\n$85,000 allocated, $915,000 unspent.\nText DONE to review, or a number to add.',
    ]);
  });

  it('given a pick whose proposal has no code yet, then its line carries the position and title alone', () => {
    expect(
      formatSmsBallot({
        scope: 'District 5',
        picks: [
          { position: 1, code: null, title: 'Uncoded project', cost: null },
        ],
        allocated: null,
        unspent: null,
        review: false,
        locale: 'en',
      }),
    ).toEqual([
      'Your District 5 ballot:\n1. Uncoded project.\nText DONE to review, or a number to add.',
    ]);
  });

  it('given no picks, then the text says the ballot is empty and how to add to it', () => {
    expect(
      formatSmsBallot({
        scope: 'District 5',
        picks: [],
        allocated: null,
        unspent: null,
        review: true,
        locale: 'en',
      }),
    ).toEqual([
      'Your ballot is empty. Text a number from your guide, or PROPOSALS to browse.',
    ]);
  });
});

describe('pick changes', () => {
  it('given a removed pick, then the text names it, what is left and what to do next', () => {
    expect(
      formatSmsPickRemoved({
        title: 'Tree planting',
        remaining: '$1,000,000',
        locale: 'en',
      }),
    ).toBe(
      'Removed "Tree planting". $1,000,000 left. Text a number to add, or DONE to review.',
    );
    expect(
      formatSmsPickRemoved({
        title: 'Tree planting',
        remaining: null,
        locale: 'en',
      }),
    ).toBe('Removed "Tree planting". Text a number to add, or DONE to review.');
  });

  it('given a moved or repeated pick, then the text names its position and points at LIST', () => {
    expect(
      formatSmsPickMoved({ title: 'Bike lane', position: 1, locale: 'en' }),
    ).toBe('"Bike lane" is now pick 1. Text LIST to see the new order.');
    expect(
      formatSmsPickDuplicate({ title: 'Bike lane', position: 2, locale: 'en' }),
    ).toBe('"Bike lane" is already pick 2. Text LIST to see your ballot.');
  });
});

describe('submit replies', () => {
  it('given the shared number, then each submit reply points at SHOW for the other decisions', () => {
    expect(formatSmsBallotSubmitted({ onLine: false, locale: 'en' })).toBe(
      'Congratulations - your ballot is in! One ballot per person, and your vote is never public. Text SHOW to see your other decisions.',
    );
    expect(
      formatSmsBallotAlreadySubmitted({ onLine: false, locale: 'en' }),
    ).toBe(
      'Your ballot is already in. One ballot per person. Text SHOW to see your other decisions.',
    );
  });

  it("given the decision's own line where SHOW describes this decision, then the hint promises its status instead", () => {
    expect(formatSmsBallotSubmitted({ onLine: true, locale: 'en' })).toBe(
      "Congratulations - your ballot is in! One ballot per person, and your vote is never public. Text SHOW for this decision's status.",
    );
    expect(
      formatSmsBallotAlreadySubmitted({ onLine: true, locale: 'en' }),
    ).toBe(
      "Your ballot is already in. One ballot per person. Text SHOW for this decision's status.",
    );
  });

  it('given an empty SUBMIT, then the hint carries the slug on the shared number and drops it on the line', () => {
    expect(formatSmsBallotEmptySubmit({ slug: null, locale: 'en' })).toBe(
      'Your ballot is empty. Text PROPOSALS to browse, then a number to pick.',
    );
    expect(
      formatSmsBallotEmptySubmit({ slug: 'park-funding', locale: 'en' }),
    ).toBe(
      'Your ballot is empty. Text PROPOSALS park-funding to browse, then a number to pick.',
    );
  });

  it('given a refused ballot, then the reason is followed by a review hint', () => {
    expect(
      formatSmsBallotRefused({
        reason: 'voting closed while you were picking',
        locale: 'en',
      }),
    ).toBe(
      'Your ballot was not cast: voting closed while you were picking\nText DONE to review your ballot.',
    );
  });
});

describe('formatSmsNotOnYourBallot', () => {
  it('given a code that is not a pick, then the text repeats the code and points at LIST', () => {
    expect(formatSmsNotOnYourBallot({ code: 999, locale: 'en' })).toBe(
      'No pick with number 999 is on your ballot. Text LIST to see your picks.',
    );
  });
});

describe('formatSmsBallot on an unranked phase', () => {
  it('given DONE where order is not rank, then the ranking note is left out', () => {
    expect(
      formatSmsBallot({
        scope: 'District 5',
        picks: [{ position: 1, code: 106, title: 'Tree planting', cost: null }],
        allocated: null,
        unspent: null,
        review: true,
        ranked: false,
        locale: 'en',
      }),
    ).toEqual([
      'Your District 5 ballot:\n1. 106 Tree planting.\nReply SUBMIT to cast your ballot.',
    ]);
  });
});
