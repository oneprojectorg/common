import { describe, expect, it } from 'vitest';

import {
  PDF_EXPORT_MAX_PROPOSALS,
  isChoosingProposalExportFields,
  isOverPdfExportLimit,
} from './proposalExportFormat';

describe('isChoosingProposalExportFields', () => {
  it.each([
    { format: 'csv', proposalFieldsChoice: 'chosen', isChoosing: true },
    { format: 'csv', proposalFieldsChoice: 'all', isChoosing: false },
    { format: 'pdf', proposalFieldsChoice: 'chosen', isChoosing: false },
    { format: 'pdf', proposalFieldsChoice: 'all', isChoosing: false },
  ] as const)(
    'is $isChoosing for a $format export with $proposalFieldsChoice fields',
    ({ format, proposalFieldsChoice, isChoosing }) => {
      expect(
        isChoosingProposalExportFields({ format, proposalFieldsChoice }),
      ).toBe(isChoosing);
    },
  );
});

const pickedIds = (count: number) =>
  new Set(Array.from({ length: count }, (_, index) => `proposal-${index}`));

describe('isOverPdfExportLimit', () => {
  it.each([
    { proposalCount: PDF_EXPORT_MAX_PROPOSALS, isOver: false },
    { proposalCount: PDF_EXPORT_MAX_PROPOSALS + 1, isOver: true },
    { proposalCount: undefined, isOver: false },
  ])(
    'is $isOver for every proposal in a phase of $proposalCount',
    ({ proposalCount, isOver }) => {
      expect(
        isOverPdfExportLimit({
          proposalScope: { choice: 'all', pickedIds: new Set() },
          proposalCount,
        }),
      ).toBe(isOver);
    },
  );

  it.each([
    { pickedCount: PDF_EXPORT_MAX_PROPOSALS, isOver: false },
    { pickedCount: PDF_EXPORT_MAX_PROPOSALS + 1, isOver: true },
  ])(
    'is $isOver for $pickedCount picked proposals, whatever the phase holds',
    ({ pickedCount, isOver }) => {
      expect(
        isOverPdfExportLimit({
          proposalScope: {
            choice: 'selected',
            pickedIds: pickedIds(pickedCount),
          },
          proposalCount: PDF_EXPORT_MAX_PROPOSALS * 5,
        }),
      ).toBe(isOver);
    },
  );
});
