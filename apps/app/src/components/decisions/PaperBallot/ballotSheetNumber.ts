const SHEET_NUMBER_DIGITS = 6;

/** A sheet number as it is printed: zero-padded to six digits. */
export const formatBallotSheetNumber = (sheetNumber: number): string =>
  String(sheetNumber).padStart(SHEET_NUMBER_DIGITS, '0');
