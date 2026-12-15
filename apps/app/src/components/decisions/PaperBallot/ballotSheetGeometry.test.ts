import { describe, expect, it } from 'vitest';

import {
  BALLOT_SHEET_CONTENT,
  BALLOT_SHEET_FOOTER,
  BALLOT_SHEET_INSTRUCTIONS,
  BALLOT_SHEET_NUMBER,
  BALLOT_SHEET_PAGE,
  BALLOT_SHEET_QR_CODE,
  BALLOT_SHEET_REGISTRATION_MARK,
  BALLOT_SHEET_TABLE,
  BALLOT_SHEET_UNITS_PER_INCH,
  getBallotSheetCircleCenter,
  getBallotSheetColumnWidths,
  getBallotSheetCostInlineEnd,
  getBallotSheetRankColumnCenters,
  getBallotSheetRankColumnPitch,
  getBallotSheetRowTop,
} from './ballotSheetGeometry';

const RANK_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 12, 16];

describe('ballotSheetGeometry', () => {
  it('is a US Letter page', () => {
    expect(BALLOT_SHEET_PAGE.width / BALLOT_SHEET_UNITS_PER_INCH).toBe(8.5);
    expect(BALLOT_SHEET_PAGE.height / BALLOT_SHEET_UNITS_PER_INCH).toBe(11);
  });

  it('keeps the content area clear of the registration marks', () => {
    const markEnd =
      BALLOT_SHEET_REGISTRATION_MARK.inset +
      BALLOT_SHEET_REGISTRATION_MARK.size;

    expect(BALLOT_SHEET_CONTENT.inlineStart).toBeGreaterThan(markEnd);
    expect(BALLOT_SHEET_CONTENT.inlineEnd).toBeLessThan(
      BALLOT_SHEET_PAGE.width - markEnd,
    );
    expect(BALLOT_SHEET_CONTENT.top).toBeGreaterThan(markEnd);
    expect(
      BALLOT_SHEET_CONTENT.inlineEnd - BALLOT_SHEET_CONTENT.inlineStart,
    ).toBe(BALLOT_SHEET_CONTENT.width);
  });

  it('ends the code at the end of the content area and above the instructions', () => {
    expect(BALLOT_SHEET_QR_CODE.inlineStart + BALLOT_SHEET_QR_CODE.size).toBe(
      BALLOT_SHEET_CONTENT.inlineEnd,
    );
    expect(BALLOT_SHEET_QR_CODE.top + BALLOT_SHEET_QR_CODE.size).toBeLessThan(
      BALLOT_SHEET_INSTRUCTIONS.top,
    );
  });

  it('puts the five reference columns at the reference positions', () => {
    expect(getBallotSheetRankColumnCenters(5)).toEqual([
      536, 584, 632, 680, 728,
    ]);
    expect(getBallotSheetCostInlineEnd(5)).toBe(496);
    expect(
      getBallotSheetCircleCenter({ rowIndex: 0, rankIndex: 0, rankCount: 5 }),
    ).toEqual({ inline: 536, top: 399.5 });
    expect(
      getBallotSheetCircleCenter({ rowIndex: 11, rankIndex: 4, rankCount: 5 }),
    ).toEqual({ inline: 728, top: 894.5 });
  });

  it.each(RANK_COUNTS)(
    'keeps every circle of %i rank columns inside the content area, after the cost',
    (rankCount) => {
      const centers = getBallotSheetRankColumnCenters(rankCount);
      const radius = BALLOT_SHEET_TABLE.circleDiameter / 2;

      expect(centers).toHaveLength(rankCount);
      expect((centers.at(-1) ?? Number.NaN) + radius).toBeLessThan(
        BALLOT_SHEET_CONTENT.inlineEnd,
      );

      const costInlineEnd = getBallotSheetCostInlineEnd(rankCount);

      expect((centers[0] ?? Number.NaN) - radius).toBeGreaterThan(
        costInlineEnd,
      );
      expect(
        costInlineEnd -
          BALLOT_SHEET_TABLE.costWidth -
          BALLOT_SHEET_TABLE.titleInlineStart,
      ).toBeGreaterThanOrEqual(BALLOT_SHEET_TABLE.minTitleWidth);
    },
  );

  // The sheet lays the row out as a grid of these widths that ends at the
  // content edge. The positions above must be where that grid puts the ink.
  it.each(RANK_COUNTS)(
    'puts the grid columns of %i ranks at the positions of the circles',
    (rankCount) => {
      const widths = getBallotSheetColumnWidths(rankCount);
      const ranksInlineStart =
        BALLOT_SHEET_CONTENT.inlineEnd - widths.rank * rankCount;

      expect(
        Array.from(
          { length: rankCount },
          (_, rankIndex) =>
            ranksInlineStart + widths.rank * rankIndex + widths.rank / 2,
        ),
      ).toEqual(getBallotSheetRankColumnCenters(rankCount));
      expect(ranksInlineStart - widths.costPaddingEnd).toBe(
        getBallotSheetCostInlineEnd(rankCount),
      );
      expect(BALLOT_SHEET_TABLE.numberInlineStart + widths.number).toBe(
        BALLOT_SHEET_TABLE.titleInlineStart,
      );
    },
  );

  it('keeps the full pitch up to eight rank columns, then narrows the columns and not the title', () => {
    expect(RANK_COUNTS.map(getBallotSheetRankColumnPitch)).toEqual([
      48, 48, 48, 48, 48, 48, 48, 48, 32, 24,
    ]);
    expect(getBallotSheetRankColumnCenters(5).at(-1)).toBe(
      BALLOT_SHEET_TABLE.lastRankColumnCenter,
    );
  });

  it('separates neighbouring circles in both directions', () => {
    expect(BALLOT_SHEET_TABLE.minRankColumnPitch).toBeGreaterThan(
      BALLOT_SHEET_TABLE.circleDiameter,
    );
    expect(BALLOT_SHEET_TABLE.rowHeight).toBeGreaterThan(
      BALLOT_SHEET_TABLE.circleDiameter,
    );
  });

  it('fits the maximum number of rows between the headings and the footer', () => {
    expect(getBallotSheetRowTop(0)).toBe(BALLOT_SHEET_TABLE.rowsTop);
    expect(BALLOT_SHEET_TABLE.headerTop).toBeLessThan(
      BALLOT_SHEET_TABLE.rowsTop,
    );
    expect(getBallotSheetRowTop(BALLOT_SHEET_TABLE.maxRows)).toBeLessThan(
      BALLOT_SHEET_FOOTER.ruleTop,
    );
    // The voter budget rule moves the table down by its line.
    expect(getBallotSheetRowTop(0, true)).toBe(
      BALLOT_SHEET_TABLE.rowsTop + BALLOT_SHEET_INSTRUCTIONS.ruleLineHeight,
    );
    expect(getBallotSheetRowTop(BALLOT_SHEET_TABLE.maxRows, true)).toBeLessThan(
      BALLOT_SHEET_FOOTER.ruleTop,
    );
    expect(BALLOT_SHEET_FOOTER.ruleTop).toBeLessThan(
      BALLOT_SHEET_PAGE.height -
        BALLOT_SHEET_REGISTRATION_MARK.inset -
        BALLOT_SHEET_REGISTRATION_MARK.size,
    );
  });

  it('sets the sheet number at the E-13B pitch and height', () => {
    expect(BALLOT_SHEET_NUMBER.digitPitch / BALLOT_SHEET_UNITS_PER_INCH).toBe(
      1 / 8,
    );
    expect(
      BALLOT_SHEET_NUMBER.height / BALLOT_SHEET_UNITS_PER_INCH,
    ).toBeCloseTo(0.117, 3);
    expect(BALLOT_SHEET_NUMBER.width).toBe(
      BALLOT_SHEET_NUMBER.digitCount * BALLOT_SHEET_NUMBER.digitPitch,
    );
    expect(BALLOT_SHEET_NUMBER.top + BALLOT_SHEET_NUMBER.height).toBe(
      BALLOT_SHEET_NUMBER.baseline,
    );
  });

  it('ends the sheet number at the end of the content area with clear space around it', () => {
    const { clearSpace } = BALLOT_SHEET_NUMBER;

    expect(BALLOT_SHEET_NUMBER.inlineStart + BALLOT_SHEET_NUMBER.width).toBe(
      BALLOT_SHEET_CONTENT.inlineEnd,
    );
    expect(BALLOT_SHEET_NUMBER.top).toBeGreaterThanOrEqual(
      BALLOT_SHEET_FOOTER.ruleTop + BALLOT_SHEET_FOOTER.ruleWidth + clearSpace,
    );
    expect(BALLOT_SHEET_NUMBER.baseline + clearSpace).toBeLessThanOrEqual(
      BALLOT_SHEET_PAGE.height -
        BALLOT_SHEET_REGISTRATION_MARK.inset -
        BALLOT_SHEET_REGISTRATION_MARK.size,
    );
    expect(BALLOT_SHEET_NUMBER.digitPitch).toBeGreaterThanOrEqual(clearSpace);
  });
});
