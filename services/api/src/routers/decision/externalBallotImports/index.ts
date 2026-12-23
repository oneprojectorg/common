import { mergeRouters } from '../../../trpcFactory';
import { countExternalBallotScansRouter } from './countExternalBallotScans';
import { createExternalBallotImportRouter } from './createExternalBallotImport';
import { getExternalBallotScanRouter } from './getExternalBallotScan';
import { getExternalBallotScanCountsRouter } from './getExternalBallotScanCounts';
import { getOpenExternalBallotImportRouter } from './getOpenExternalBallotImport';
import { listExternalBallotScansRouter } from './listExternalBallotScans';
import { removeExternalBallotScanRouter } from './removeExternalBallotScan';
import { restoreExternalBallotScanRouter } from './restoreExternalBallotScan';
import { reviewExternalBallotScanRouter } from './reviewExternalBallotScan';
import { setExternalBallotScanAsideRouter } from './setExternalBallotScanAside';
import { signExternalBallotUploadUrlsRouter } from './signExternalBallotUploadUrls';

// The reading workflow's writers (`recordExternalBallotReading`,
// `markExternalBallotScanFailed`, `addExternalBallotScanPages`) check no
// access, so they have no procedure here (ADR 0013).
export const externalBallotImportsRouter = mergeRouters(
  signExternalBallotUploadUrlsRouter,
  createExternalBallotImportRouter,
  listExternalBallotScansRouter,
  getExternalBallotScanRouter,
  getExternalBallotScanCountsRouter,
  getOpenExternalBallotImportRouter,
  reviewExternalBallotScanRouter,
  countExternalBallotScansRouter,
  setExternalBallotScanAsideRouter,
  restoreExternalBallotScanRouter,
  removeExternalBallotScanRouter,
);
