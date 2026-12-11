import { describe, expect, it } from 'vitest';

import { getDevelopPlaceholderCaptionKey } from './DevelopPlaceholderPhaseCard';

describe('getDevelopPlaceholderCaptionKey', () => {
  it.each([
    [{ isSkipped: false, isDraft: true }, 'developPlaceholderAvailableSoon'],
    [{ isSkipped: false, isDraft: false }, 'developPlaceholderDatesToCome'],
    [{ isSkipped: true, isDraft: true }, 'developPlaceholderSkippedHint'],
    [{ isSkipped: true, isDraft: false }, 'developPlaceholderSkippedHint'],
  ])('captions %j with %s', (state, key) => {
    expect(getDevelopPlaceholderCaptionKey(state)).toBe(key);
  });
});
