import { mergeRouters } from '../../../trpcFactory';
import { createBallotBatchRouter } from './createBallotBatch';
import { getBallotPrintOptionsRouter } from './getBallotPrintOptions';
import { getBallotSheetPreviewRouter } from './getBallotSheetPreview';
import { listBallotBatchesRouter } from './listBallotBatches';
import { voidBallotBatchRouter } from './voidBallotBatch';

export const ballotBatchesRouter = mergeRouters(
  getBallotPrintOptionsRouter,
  getBallotSheetPreviewRouter,
  createBallotBatchRouter,
  listBallotBatchesRouter,
  voidBallotBatchRouter,
);
