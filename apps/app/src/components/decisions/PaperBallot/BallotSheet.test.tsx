// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';

import arabic from '../../../lib/i18n/dictionaries/ar.json';
import english from '../../../lib/i18n/dictionaries/en.json';
import { BallotSheet, type BallotSheetContent } from './BallotSheet';

const REFERENCE_PROPOSALS: [string, string][] = [
  ['Improve bike lane safety signage', '$150,000'],
  ['Enhance pedestrian crosswalk visibility', '$200,000'],
  ['Install solar panels on city hall roof', '$350,000'],
  ['Renovate community center gym', '$395,000'],
  ['Create a community garden downtown', '$45,000'],
  ['Expand public library hours', '$25,000'],
  ['Launch youth coding workshops', '$35,000'],
  ['Develop mobile app for city services', '$70,000'],
  ['Upgrade playground at Riverside Park', '$120,000'],
  ['Plant 500 street trees', '$95,000'],
  ['Add benches and shelters at bus stops', '$60,000'],
  ['Free wi-fi in public plazas', '$85,000'],
];

const referenceContent: BallotSheetContent = {
  decisionName: 'Our Voice, Our Choice',
  categoryName: 'District 5',
  isRanked: true,
  rankCount: 5,
  rankPoints: [5, 4, 3, 2, 1],
  budget: '$1,000,000',
  voterBudget: null,
  proposals: REFERENCE_PROPOSALS.map(([title, cost], index) => ({
    id: `proposal-${index}`,
    // Not the row position, so a sheet that printed it would fail.
    shortCode: 900 + index,
    title,
    cost,
  })),
};

const DECISION_URL = 'https://common.example/en/decisions/our-voice';

const renderSheet = ({
  content = referenceContent,
  logoUrl = 'https://assets.example/logo.png',
  locale = 'en',
}: {
  content?: BallotSheetContent;
  logoUrl?: string | null;
  locale?: 'en' | 'ar';
} = {}) =>
  render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === 'ar' ? arabic : english}
      timeZone="UTC"
    >
      <BallotSheet
        content={content}
        sheetNumber={127}
        logoUrl={logoUrl}
        decisionUrl={DECISION_URL}
      />
    </NextIntlClientProvider>,
  );

const getScoringText = (container: HTMLElement) =>
  container.querySelector('.ballot-sheet-scoring')?.textContent ?? null;

afterEach(cleanup);

describe('BallotSheet', () => {
  it('prints the reference sheet word for word', () => {
    const { container } = renderSheet();

    expect(
      screen.getByRole('heading', { level: 1, name: 'District 5' }),
    ).toBeDefined();
    expect(container.querySelector('.ballot-sheet-overline')?.textContent).toBe(
      'Our Voice, Our Choice',
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'How to vote' }),
    ).toBeDefined();
    expect(screen.getByText('Fill the circle like this')).toBeDefined();
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual([
      'Rank up to 5 proposals. Fill the 1st column for your top choice, the 2nd for your next, and so on.',
      'One circle per column and one per row. You do not have to rank 5. Use a dark pen.',
    ]);
    expect(getScoringText(container)).toBe(
      "Your 1st choice gets 5 points, 2nd gets 4, 3rd gets 3, 4th gets 2, and 5th gets 1. Proposals with the most points are funded first until District 5's $1,000,000 runs out.",
    );
    expect(
      screen.getAllByRole('columnheader').map((cell) => cell.textContent),
    ).toEqual(['#', 'Proposal', 'Cost', '1st', '2nd', '3rd', '4th', '5th']);
    expect(container.querySelector('footer')?.textContent).toBe(
      'Our Voice, Our Choice Budget, District 5 Ballot',
    );
    expect(
      container.querySelector('.ballot-sheet-sheet-number')?.textContent,
    ).toBe('No. 000127');
    expect(
      container.querySelector('.ballot-sheet-sheet-number-label')?.textContent,
    ).toBe('No.');
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      'https://assets.example/logo.png',
    );
    expect(container.querySelectorAll('.print-registration-mark')).toHaveLength(
      4,
    );
    expect(container.querySelector('.ballot-sheet-qr-code svg')).not.toBeNull();
  });

  it('prints one numbered row for each proposal with one circle for each rank', () => {
    const { container } = renderSheet();
    const rows = within(screen.getAllByRole('rowgroup')[1]!).getAllByRole(
      'row',
    );

    expect(rows).toHaveLength(12);
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .slice(0, 3)
          .map((cell) => cell.textContent),
      ),
    ).toEqual(
      REFERENCE_PROPOSALS.map(([title, cost], index) => [
        String(index + 1),
        title,
        cost,
      ]),
    );
    expect(
      rows.map((row) => row.querySelectorAll('.ballot-sheet-circle').length),
    ).toEqual(Array.from({ length: 12 }, () => 5));
    expect(container.textContent).not.toContain('900');
  });

  it('prints the decision name as the title when the ballot has no category', () => {
    const { container } = renderSheet({
      content: { ...referenceContent, categoryName: null },
    });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Our Voice, Our Choice' }),
    ).toBeDefined();
    expect(container.querySelector('.ballot-sheet-overline')).toBeNull();
    expect(getScoringText(container)).toBe(
      'Your 1st choice gets 5 points, 2nd gets 4, 3rd gets 3, 4th gets 2, and 5th gets 1. Proposals with the most points are funded first until the $1,000,000 runs out.',
    );
    expect(container.querySelector('footer')?.textContent).toBe(
      'Our Voice, Our Choice Ballot',
    );
  });

  it('prints the budget sentence alone when the ranks have no points', () => {
    const { container } = renderSheet({
      content: { ...referenceContent, rankPoints: null },
    });

    expect(getScoringText(container)).toBe(
      "Proposals with the most points are funded first until District 5's $1,000,000 runs out.",
    );
  });

  it('prints the points sentence alone when the ballot has no budget', () => {
    const { container } = renderSheet({
      content: {
        ...referenceContent,
        rankCount: 3,
        rankPoints: [3, 2, 1],
        budget: null,
      },
    });

    expect(getScoringText(container)).toBe(
      'Your 1st choice gets 3 points, 2nd gets 2, and 3rd gets 1.',
    );
    expect(
      screen.getAllByRole('columnheader').map((cell) => cell.textContent),
    ).toEqual(['#', 'Proposal', 'Cost', '1st', '2nd', '3rd']);
    expect(screen.getAllByRole('listitem')[0]?.textContent).toContain(
      'Rank up to 3 proposals.',
    );
  });

  it('prints no scoring text when the ballot has no points and no budget', () => {
    const { container } = renderSheet({
      content: { ...referenceContent, rankPoints: null, budget: null },
    });

    expect(container.querySelector('.ballot-sheet-scoring')).toBeNull();
  });

  it('prints the most one voter can spend when the phase sets a voter budget', () => {
    const { container } = renderSheet({
      content: { ...referenceContent, voterBudget: '$300,000' },
    });

    expect(screen.getAllByRole('listitem')[2]?.textContent).toBe(
      'Your choices can cost up to $300,000 in total.',
    );
    // The table makes room for the line.
    expect(
      container.querySelector<HTMLElement>('.ballot-sheet-table')?.style.top,
    ).toBe('370.5px');
  });

  it('narrows the rank columns of a sheet with more than eight ranks', () => {
    const { container } = renderSheet({
      content: { ...referenceContent, rankCount: 12, rankPoints: null },
    });

    expect(
      container
        .querySelector<HTMLElement>('.ballot-sheet-row')
        ?.style.gridTemplateColumns.endsWith('repeat(12, 32px)'),
    ).toBe(true);
  });

  it('prints one circle for each proposal when the ballot has no ranks', () => {
    const { container } = renderSheet({
      content: { ...referenceContent, isRanked: false, rankPoints: null },
    });
    const rows = within(screen.getAllByRole('rowgroup')[1]!).getAllByRole(
      'row',
    );

    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual([
      'Choose up to 5 proposals. Fill the circle in the row of each one you choose.',
      'One circle per row. You do not have to choose 5. Use a dark pen.',
    ]);
    expect(
      screen.getAllByRole('columnheader').map((cell) => cell.textContent),
    ).toEqual(['#', 'Proposal', 'Cost', 'Vote']);
    expect(
      rows.map((row) => row.querySelectorAll('.ballot-sheet-circle').length),
    ).toEqual(Array.from({ length: 12 }, () => 1));
    // The budget sentence is about points, which this ballot does not give.
    expect(container.querySelector('.ballot-sheet-scoring')).toBeNull();
  });

  it('prints no logo and an empty cost when they are absent', () => {
    const { container } = renderSheet({
      logoUrl: null,
      content: {
        ...referenceContent,
        proposals: [
          { id: 'only', shortCode: 900, title: 'Plant trees', cost: null },
        ],
      },
    });

    expect(container.querySelector('img')).toBeNull();
    expect(
      within(screen.getAllByRole('rowgroup')[1]!)
        .getAllByRole('cell')
        .slice(0, 3)
        .map((cell) => cell.textContent),
    ).toEqual(['1', 'Plant trees', '']);
  });

  it('translates the sheet into Arabic and isolates the text a person wrote', () => {
    const { container } = renderSheet({ locale: 'ar' });

    expect(
      screen.getByRole('heading', { level: 2, name: 'طريقة التصويت' }),
    ).toBeDefined();
    expect(
      screen.getAllByRole('columnheader').map((cell) => cell.textContent),
    ).toEqual(['#', 'المقترح', 'التكلفة', '1', '2', '3', '4', '5']);
    expect(
      container.querySelector('.ballot-sheet-sheet-number')?.textContent,
    ).toBe('رقم 000127');
    // Latin digits, left to right, whatever the direction of the sheet.
    const digits = container.querySelector('.ballot-sheet-sheet-number-digits');
    expect(digits?.textContent).toBe('000127');
    expect(digits?.getAttribute('dir')).toBe('ltr');
    expect(container.querySelector('.ballot-sheet')?.getAttribute('dir')).toBe(
      'rtl',
    );
    expect(
      [...container.querySelectorAll('.ballot-sheet-scoring bdi')].map(
        (isolated) => isolated.textContent,
      ),
    ).toEqual(['District 5', '$1,000,000']);
    expect(
      screen
        .getByRole('heading', { level: 1, name: 'District 5' })
        .getAttribute('dir'),
    ).toBe('auto');
    expect(screen.getByText('Plant 500 street trees').getAttribute('dir')).toBe(
      'auto',
    );
  });

  describe('when the page and the sheet read in opposite directions', () => {
    const ARABIC_TITLE = 'زراعة 500 شجرة في الشوارع';
    const mixedContent: BallotSheetContent = {
      ...referenceContent,
      proposals: [
        { id: 'latin', shortCode: 900, title: 'Plant trees', cost: null },
        { id: 'arabic', shortCode: 901, title: ARABIC_TITLE, cost: null },
      ],
    };
    // Alignment is CSS keyed on the sheet's own `dir`; a class that reads the
    // direction of an ancestor would follow the page instead.
    const getAlignedBlocks = (container: HTMLElement) => [
      ...container.querySelectorAll(
        '.ballot-sheet-overline, .ballot-sheet-title, .ballot-sheet-proposal',
      ),
    ];

    afterEach(() => {
      document.documentElement.removeAttribute('dir');
    });

    it('keeps an English sheet left to right on a right-to-left page', () => {
      document.documentElement.setAttribute('dir', 'rtl');

      const { container } = renderSheet({ content: mixedContent });
      const blocks = getAlignedBlocks(container);

      expect(
        container.querySelector('.ballot-sheet')?.getAttribute('dir'),
      ).toBe('ltr');
      expect(blocks).toHaveLength(4);
      expect(blocks.map((block) => block.getAttribute('dir'))).toEqual(
        blocks.map(() => 'auto'),
      );
      expect(blocks.map((block) => block.className)).toEqual([
        'ballot-sheet-overline',
        'ballot-sheet-title',
        'ballot-sheet-proposal',
        'ballot-sheet-proposal',
      ]);
    });

    it('keeps an Arabic sheet right to left on a left-to-right page', () => {
      document.documentElement.setAttribute('dir', 'ltr');

      const { container } = renderSheet({
        content: mixedContent,
        locale: 'ar',
      });
      const blocks = getAlignedBlocks(container);

      expect(
        container.querySelector('.ballot-sheet')?.getAttribute('dir'),
      ).toBe('rtl');
      expect(blocks.map((block) => block.getAttribute('dir'))).toEqual(
        blocks.map(() => 'auto'),
      );
      expect(blocks.map((block) => block.className)).toEqual([
        'ballot-sheet-overline',
        'ballot-sheet-title',
        'ballot-sheet-proposal',
        'ballot-sheet-proposal',
      ]);
    });

    it('positions a heading from the edge of the sheet, not from the direction of its text', () => {
      const { container } = renderSheet({
        content: { ...referenceContent, decisionName: ARABIC_TITLE },
      });
      const lines = [
        ...container.querySelectorAll<HTMLElement>(
          '.ballot-sheet-heading-line',
        ),
      ];

      expect(lines.map((line) => line.textContent)).toEqual([
        ARABIC_TITLE,
        'District 5',
      ]);
      // The positioned box has no direction of its own, so it takes the sheet's.
      expect(lines.map((line) => line.getAttribute('dir'))).toEqual([
        null,
        null,
      ]);
      expect(lines.map((line) => line.style.insetInlineStart)).toEqual([
        '64px',
        '64px',
      ]);
    });
  });
});
