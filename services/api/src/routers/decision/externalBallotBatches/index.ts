import { mergeRouters } from '../../../trpcFactory';
import { createExternalBallotBatchRouter } from './createExternalBallotBatch';
import { getExternalBallotOptionsRouter } from './getExternalBallotOptions';
import { getExternalBallotPreviewRouter } from './getExternalBallotPreview';
import { listExternalBallotBatchesRouter } from './listExternalBallotBatches';

export const externalBallotBatchesRouter = mergeRouters(
  getExternalBallotOptionsRouter,
  getExternalBallotPreviewRouter,
  createExternalBallotBatchRouter,
  listExternalBallotBatchesRouter,
);
