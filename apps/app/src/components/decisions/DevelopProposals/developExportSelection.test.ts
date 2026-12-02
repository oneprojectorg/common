import { describe, expect, it } from 'vitest';

import {
  DEFAULT_DEVELOP_EXPORT_SELECTION,
  getDevelopExportInput,
} from './developExportSelection';

describe('getDevelopExportInput', () => {
  it('asks for sources and reviews by default', () => {
    expect(getDevelopExportInput(DEFAULT_DEVELOP_EXPORT_SELECTION)).toEqual({
      includeSources: true,
      includeReviews: true,
    });
  });

  it('sends only the sources flag when reviews are off', () => {
    expect(
      getDevelopExportInput({ includeSources: true, includeReviews: false }),
    ).toEqual({ includeSources: true });
  });

  it('sends no flags and no review fields when nothing is included', () => {
    expect(
      getDevelopExportInput({ includeSources: false, includeReviews: false }),
    ).toEqual({});
  });
});
