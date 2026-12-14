import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { DEFAULT_PHASE_EXPORT_SELECTION } from './phaseExportSelection';
import {
  canExportProposalIds,
  getProposalIdsExportInput,
} from './proposalIdsExportSelection';

const PROPOSAL_IDS = [
  '0b9f8f7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b',
  '1c0a9b8c-2d3e-4f5a-9b0c-1d2e3f4a5b6c',
];

describe('getProposalIdsExportInput', () => {
  it('exports exactly the listed proposals, with every field and no reviews', () => {
    expect(
      getProposalIdsExportInput({
        selection: DEFAULT_PHASE_EXPORT_SELECTION,
        proposalIds: PROPOSAL_IDS,
      }),
    ).toEqual({
      proposalIds: PROPOSAL_IDS,
      reviewFields: [],
    });
  });

  it('keeps the listed proposals when the scope holds picked ids', () => {
    const input = getProposalIdsExportInput({
      selection: {
        ...DEFAULT_PHASE_EXPORT_SELECTION,
        proposalScope: {
          choice: 'selected',
          pickedIds: new Set(['2d1b0c9d-3e4f-4a5b-8c1d-2e3f4a5b6c7d']),
        },
      },
      proposalIds: PROPOSAL_IDS,
    });

    expect(input.proposalIds).toEqual(PROPOSAL_IDS);
  });

  it('carries the chosen proposal fields', () => {
    const input = getProposalIdsExportInput({
      selection: {
        ...DEFAULT_PHASE_EXPORT_SELECTION,
        proposalFieldsChoice: 'chosen',
        chosenProposalFieldKeys: new Set(['title']),
      },
      proposalIds: PROPOSAL_IDS,
    });

    expect(input.proposalFields).toContain('title');
  });
});

describe('canExportProposalIds', () => {
  it('allows a loaded, non-empty list', () => {
    expect(canExportProposalIds(PROPOSAL_IDS)).toBe(true);
  });

  it('refuses while the ids load', () => {
    expect(canExportProposalIds(undefined)).toBe(false);
  });

  it('refuses an empty list', () => {
    expect(canExportProposalIds([])).toBe(false);
  });

  it('refuses a list over the export row limit', () => {
    const farOverLimit = Array.from({ length: 10_000 }, () => randomUUID());

    expect(canExportProposalIds(farOverLimit)).toBe(false);
  });
});
