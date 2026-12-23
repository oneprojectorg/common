import type { ExternalBallotBatchSnapshot } from '@op/types/externalBallotBatch';
import type { ExternalBallotReading } from '@op/types/externalBallotScan';
import type { BallotSheetDirection } from '@op/types/externalBallotSheet';

/** An image as RGBA bytes, row by row: the shape of a canvas `ImageData`. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** A printed batch the sheet may belong to. The caller looks them up; the reader never queries. */
export interface BallotReaderBatch {
  id: string;
  firstNumber: number;
  lastNumber: number;
  snapshot: ExternalBallotBatchSnapshot;
  direction: BallotSheetDirection;
}

export interface ReadBallotOptions {
  /** The batches of the decision the scan was uploaded to. */
  batches: BallotReaderBatch[];
  /** The URL the QR code of this decision's sheets holds. */
  decisionUrl: string;
}

export interface ReadBallotResult {
  reading: ExternalBallotReading;
  /** The batch the sheet number belongs to; null when the number was not read or is in no batch. */
  batchId: string | null;
  /** The text direction the sheet was read in; null when the corners were not found. */
  direction: BallotSheetDirection | null;
  /** The sheet turned upright and straightened to 816 by 1056; null when the corners were not found. */
  rectified: RgbaImage | null;
}

/** The problems a reading can report, as stable codes. */
export const BALLOT_READER_ISSUES = [
  /** Fewer than four registration marks were found. */
  'corners_not_found',
  /** No QR code was decoded; the orientation was taken from the sheet number. */
  'qr_unreadable',
  /** The QR code holds another decision's URL. */
  'wrong_decision',
  /** The QR code stands on the side the batch's language does not put it. */
  'direction_mismatch',
  /** A digit of the sheet number could not be read. */
  'number_unreadable',
  /** Every digit was read, but one only just beat the next best digit. */
  'number_uncertain',
  /** The sheet number is in none of the decision's batches. */
  'number_not_in_batch',
  /** A circle is neither clearly filled nor clearly empty. */
  'ambiguous_mark',
  /** A circle holds a mark that does not fill it, such as a cross or a tick. */
  'stray_mark',
  /** More circles are filled than the ballot allows. */
  'too_many_choices',
  /** A ranked ballot has two ranks in one row, or one rank in two rows. */
  'rank_conflict',
  /** The marked proposals cost more than the voter budget. */
  'over_budget',
] as const;

export type BallotReaderIssue = (typeof BALLOT_READER_ISSUES)[number];
