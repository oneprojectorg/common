import { describe, expect, it } from 'vitest';

import { DEFAULT_PHASE_EXPORT_SELECTION } from './phaseExportSelection';
import { getResultsExportInput } from './resultsExportSelection';

const SELECTED_PROPOSAL_IDS = [
  '0b9f8f7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b',
  '1c0a9b8c-2d3e-4f5a-9b0c-1d2e3f4a5b6c',
];

describe('getResultsExportInput', () => {
  it('exports exactly the selected proposals, with every field and no reviews', () => {
    expect(
      getResultsExportInput({
        selection: DEFAULT_PHASE_EXPORT_SELECTION,
        selectedProposalIds: SELECTED_PROPOSAL_IDS,
      }),
    ).toEqual({
      proposalIds: SELECTED_PROPOSAL_IDS,
      reviewFields: [],
    });
  });

  it('keeps the selected proposals when the scope holds picked ids', () => {
    const input = getResultsExportInput({
      selection: {
        ...DEFAULT_PHASE_EXPORT_SELECTION,
        proposalScope: {
          choice: 'selected',
          pickedIds: new Set(['2d1b0c9d-3e4f-4a5b-8c1d-2e3f4a5b6c7d']),
        },
      },
      selectedProposalIds: SELECTED_PROPOSAL_IDS,
    });

    expect(input.proposalIds).toEqual(SELECTED_PROPOSAL_IDS);
  });

  it('carries the chosen proposal fields', () => {
    const input = getResultsExportInput({
      selection: {
        ...DEFAULT_PHASE_EXPORT_SELECTION,
        proposalFieldsChoice: 'chosen',
        chosenProposalFieldKeys: new Set(['title']),
      },
      selectedProposalIds: SELECTED_PROPOSAL_IDS,
    });

    expect(input.proposalFields).toContain('title');
  });
});
