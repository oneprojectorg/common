import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PHASE_EXPORT_SELECTION,
  DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
  getPhaseExportInput,
  getReviewPhaseExportInput,
} from './phaseExportSelection';

const PICKED_SCOPE = {
  choice: 'selected',
  pickedIds: new Set(['water', 'bikes']),
} as const;

describe('getPhaseExportInput', () => {
  it('sends no proposal ids for all proposals', () => {
    expect(
      getPhaseExportInput({ selection: DEFAULT_PHASE_EXPORT_SELECTION }),
    ).toEqual({ proposalFields: undefined, reviewFields: [] });
  });

  it('sends the picked ids for selected proposals', () => {
    expect(
      getPhaseExportInput({
        selection: {
          ...DEFAULT_PHASE_EXPORT_SELECTION,
          proposalScope: PICKED_SCOPE,
        },
      }),
    ).toEqual({
      proposalIds: ['water', 'bikes'],
      proposalFields: undefined,
      reviewFields: [],
    });
  });
});

describe('getReviewPhaseExportInput', () => {
  it('sends the picked ids with the reviews', () => {
    expect(
      getReviewPhaseExportInput({
        selection: {
          ...DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
          proposalScope: PICKED_SCOPE,
        },
      }),
    ).toEqual({
      proposalIds: ['water', 'bikes'],
      proposalFields: undefined,
      includeReviews: true,
    });
  });

  it('sends no proposal ids and no review answers for all proposals without reviews', () => {
    expect(
      getReviewPhaseExportInput({
        selection: {
          ...DEFAULT_REVIEW_PHASE_EXPORT_SELECTION,
          includeReviews: false,
        },
      }),
    ).toEqual({ proposalFields: undefined, reviewFields: [] });
  });
});
