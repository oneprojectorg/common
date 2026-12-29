import {
  countedExternalBallotScansSchema,
  createdExternalBallotImportSchema,
  externalBallotScanCountsSchema,
  externalBallotScanDetailSchema,
  externalBallotScanStateSchema,
  externalBallotScanSummarySchema,
  externalBallotUploadUrlsSchema,
  openExternalBallotImportSchema,
} from '@op/common/client';
import type { z } from 'zod';

// The services own these shapes; the wire encodes them as they are.
export const externalBallotUploadUrlsEncoder = externalBallotUploadUrlsSchema;

export const createdExternalBallotImportEncoder =
  createdExternalBallotImportSchema;

export type CreatedExternalBallotImport = z.infer<
  typeof createdExternalBallotImportEncoder
>;

export const externalBallotScanSummaryEncoder = externalBallotScanSummarySchema;

export type ExternalBallotScanSummary = z.infer<
  typeof externalBallotScanSummaryEncoder
>;

export const externalBallotScanDetailEncoder = externalBallotScanDetailSchema;

export type ExternalBallotScanDetail = z.infer<
  typeof externalBallotScanDetailEncoder
>;

export const externalBallotScanCountsEncoder = externalBallotScanCountsSchema;

export const openExternalBallotImportEncoder = openExternalBallotImportSchema;

export const externalBallotScanStateEncoder = externalBallotScanStateSchema;

export type ExternalBallotScanState = z.infer<
  typeof externalBallotScanStateEncoder
>;

export const countedExternalBallotScansEncoder =
  countedExternalBallotScansSchema;

export type CountedExternalBallotScans = z.infer<
  typeof countedExternalBallotScansEncoder
>;
