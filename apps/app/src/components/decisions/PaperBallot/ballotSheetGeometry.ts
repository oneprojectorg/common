/**
 * The printed ballot sheet, in CSS pixels. Print resolves one CSS pixel to
 * 1/96 inch, so every value is a physical length on US Letter.
 *
 * A horizontal value is a distance from the inline-start edge of the page: the
 * left edge in a left-to-right language, the right edge in a right-to-left one.
 */
export const BALLOT_SHEET_UNITS_PER_INCH = 96;

export const BALLOT_SHEET_PAGE = { width: 816, height: 1056 } as const;

/** The square printed in each page corner, used to correct scale and skew. */
export const BALLOT_SHEET_REGISTRATION_MARK = { size: 16, inset: 24 } as const;

/** The area that holds all content except the registration marks. */
export const BALLOT_SHEET_CONTENT = {
  inlineStart: 64,
  inlineEnd: 752,
  top: 56,
  width: 688,
} as const;

export const BALLOT_SHEET_LOGO = {
  top: 56,
  height: 15,
  maxWidth: 240,
} as const;

/** Tops of the two heading lines. */
export const BALLOT_SHEET_HEADING = { overlineTop: 84, titleTop: 109 } as const;

/** The code sits at the inline-end edge of the content area. */
export const BALLOT_SHEET_QR_CODE = {
  top: 56,
  inlineStart: 688,
  size: 64,
} as const;

export const BALLOT_SHEET_INSTRUCTIONS = {
  top: 161,
  padding: 16,
  paddingBlock: 14,
  borderWidth: 1,
  radius: 8,
  sampleCircleDiameter: 20,
} as const;

export const BALLOT_SHEET_TABLE = {
  /** Top of the column headings row. */
  headerTop: 348.5,
  headerRuleWidth: 1.5,
  /** Top of the first proposal row. */
  rowsTop: 377.5,
  /** Distance between the tops of two consecutive rows, rule included. */
  rowHeight: 45,
  rowRuleWidth: 1,
  maxRows: 12,
  numberInlineStart: 64,
  titleInlineStart: 88,
  /** Space between the end of the title and the end of the cost. */
  costWidth: 80,
  /** Distance from the end of the cost to the centre of the first circle. */
  costToFirstCircle: 40,
  /** Distance between the centres of two consecutive rank columns. */
  rankColumnPitch: 48,
  /** Centre of the last rank column. */
  lastRankColumnCenter: 728,
  /** Outer diameter of a circle, stroke included. */
  circleDiameter: 20,
  circleStrokeWidth: 1.5,
} as const;

export const BALLOT_SHEET_FOOTER = {
  ruleTop: 979,
  ruleWidth: 1,
  paddingTop: 13,
} as const;

/** Inline centre of each rank column, first rank first. */
export const getBallotSheetRankColumnCenters = (rankCount: number): number[] =>
  Array.from(
    { length: rankCount },
    (_, rankIndex) =>
      BALLOT_SHEET_TABLE.lastRankColumnCenter -
      BALLOT_SHEET_TABLE.rankColumnPitch * (rankCount - 1 - rankIndex),
  );

/** Inline position where the cost column ends. */
export const getBallotSheetCostInlineEnd = (rankCount: number): number =>
  BALLOT_SHEET_TABLE.lastRankColumnCenter -
  BALLOT_SHEET_TABLE.rankColumnPitch * (rankCount - 1) -
  BALLOT_SHEET_TABLE.costToFirstCircle;

/** Top of a proposal row; `rowIndex` is zero-based. */
export const getBallotSheetRowTop = (rowIndex: number): number =>
  BALLOT_SHEET_TABLE.rowsTop + BALLOT_SHEET_TABLE.rowHeight * rowIndex;

/** Centre of the circle for one proposal row and one rank; both indexes are zero-based. */
export const getBallotSheetCircleCenter = ({
  rowIndex,
  rankIndex,
  rankCount,
}: {
  rowIndex: number;
  rankIndex: number;
  rankCount: number;
}): { inline: number; top: number } => ({
  inline:
    BALLOT_SHEET_TABLE.lastRankColumnCenter -
    BALLOT_SHEET_TABLE.rankColumnPitch * (rankCount - 1 - rankIndex),
  top:
    getBallotSheetRowTop(rowIndex) +
    (BALLOT_SHEET_TABLE.rowHeight - BALLOT_SHEET_TABLE.rowRuleWidth) / 2,
});
