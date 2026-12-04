import { describe, expect, it } from 'vitest';

import {
  DEFAULT_DEVELOP_EXPORT_SELECTION,
  getDevelopExportInput,
} from './developExportSelection';

describe('getDevelopExportInput', () => {
  it('sends no proposal ids for all proposals', () => {
    expect(
      getDevelopExportInput({ selection: DEFAULT_DEVELOP_EXPORT_SELECTION }),
    ).not.toHaveProperty('proposalIds');
  });

  it('sends the picked ids for selected proposals', () => {
    expect(
      getDevelopExportInput({
        selection: {
          ...DEFAULT_DEVELOP_EXPORT_SELECTION,
          proposalScope: { choice: 'selected', pickedIds: new Set(['water']) },
        },
      }),
    ).toEqual({
      proposalIds: ['water'],
      proposalFields: undefined,
      includeSources: true,
      includeReviews: true,
    });
  });
});
