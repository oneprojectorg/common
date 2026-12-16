// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BallotSheetContent } from './BallotSheet';
import { BallotSheets } from './BallotSheets';

const content: BallotSheetContent = {
  decisionName: 'Our Voice, Our Choice',
  categoryName: 'District 5',
  isRanked: true,
  rankCount: 2,
  rankPoints: [2, 1],
  budget: '$1,000,000',
  voterBudget: null,
  proposals: [
    { id: 'trees', shortCode: 1, title: 'Plant 500 street trees', cost: null },
  ],
};

const loadFont = vi.fn(async (_font: string, _text: string) => []);

// The sheets suspend on their dictionary, and a synchronous `act` never retries.
const renderSuspended = (element: ReactElement) =>
  act(async () => {
    render(element);
  });

beforeEach(() => {
  // jsdom has no FontFaceSet.
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { load: loadFont, ready: Promise.resolve() },
  });
});

afterEach(() => {
  cleanup();
  loadFont.mockClear();
});

describe('BallotSheets', () => {
  it('renders one numbered sheet for each count in the print language, then reports it is ready', async () => {
    const onReady = vi.fn();

    await renderSuspended(
      <BallotSheets
        content={content}
        firstSheetNumber={127}
        count={3}
        logoUrl={null}
        decisionUrl="https://common.example/fr/decisions/our-voice"
        locale="fr"
        onReady={onReady}
        onError={vi.fn()}
      />,
    );

    await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1));

    const container = document.body.querySelector(':scope > .print-document');

    expect(container?.getAttribute('lang')).toBe('fr');
    expect(container?.getAttribute('dir')).toBe('ltr');
    expect(
      [...(container?.querySelectorAll('.ballot-sheet') ?? [])].map(
        (sheet) =>
          sheet.querySelector('.ballot-sheet-sheet-number')?.textContent,
      ),
    ).toEqual(['N° 000127', 'N° 000128', 'N° 000129']);
    expect(container?.querySelector('h2')?.textContent).toBe('Comment voter');
    // The digits are set in the E-13B face, so its load is part of the wait.
    expect(
      loadFont.mock.calls.some(([, text]) => text.includes('000127')),
    ).toBe(true);
  });

  it('lays the sheets out right to left in Arabic', async () => {
    const onReady = vi.fn();

    await renderSuspended(
      <BallotSheets
        content={content}
        firstSheetNumber={1}
        count={1}
        logoUrl={null}
        decisionUrl="https://common.example/ar/decisions/our-voice"
        locale="ar"
        onReady={onReady}
        onError={vi.fn()}
      />,
    );

    await waitFor(() => expect(onReady).toHaveBeenCalledTimes(1));

    expect(
      document.body
        .querySelector(':scope > .print-document')
        ?.getAttribute('dir'),
    ).toBe('rtl');
  });

  it('sets the page to US Letter with no margin only while it is mounted', async () => {
    const getPageRules = () =>
      [...document.head.querySelectorAll('style')]
        .map((style) => style.textContent ?? '')
        .filter((css) => css.includes('@page'));

    expect(getPageRules()).toEqual([]);

    await renderSuspended(
      <BallotSheets
        content={content}
        firstSheetNumber={1}
        count={1}
        logoUrl={null}
        decisionUrl="https://common.example/en/decisions/our-voice"
        locale="en"
        onReady={vi.fn()}
        onError={vi.fn()}
      />,
    );

    // The sheets mount after their dictionary loads.
    await waitFor(() =>
      expect(getPageRules()).toEqual([
        '@page { size: 8.5in 11in; margin: 0; }',
      ]),
    );

    cleanup();

    expect(getPageRules()).toEqual([]);
    expect(document.body.querySelector('.print-document')).toBeNull();
  });
});
