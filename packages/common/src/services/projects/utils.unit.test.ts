import { describe, expect, it } from 'vitest';

import { getFirstSentence } from './utils';

describe('getFirstSentence', () => {
  it('keeps the text up to the first sentence end', () => {
    expect(getFirstSentence('  Waiting for the permit. It comes in May.')).toBe(
      'Waiting for the permit.',
    );
    expect(getFirstSentence('Is it late? Yes.')).toBe('Is it late?');
  });

  it('keeps text with no sentence end whole', () => {
    expect(getFirstSentence('Work started on site')).toBe(
      'Work started on site',
    );
  });

  it('cuts a long sentence on a word and adds an ellipsis', () => {
    const result = getFirstSentence(`${'word '.repeat(30)}end.`);

    expect(result).toBe(`${'word '.repeat(21).trimEnd()}…`);
    expect(result?.length).toBeLessThanOrEqual(110);
  });

  it('returns null for empty text', () => {
    expect(getFirstSentence('   ')).toBeNull();
  });
});
