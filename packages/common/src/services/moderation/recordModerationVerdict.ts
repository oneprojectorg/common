import { type DbClient, db } from '@op/db/client';
import type { ModerationFlag } from '@op/db/schema';
import { Events } from '@op/events';

import { detachProposalForModeration } from '../decision/detachProposalForModeration';
import { writeOutboxEvent } from '../notifications/writeOutboxEvent';
import {
  type ApplyModerationVerdictResult,
  applyModerationVerdict,
} from './applyModerationVerdict';
import {
  createAutomatedFlag,
  findOpenModerationFlag,
  markFlagDismissed,
  markFlagFlagged,
} from './moderationFlagStore';
import {
  recordSubmissionVerdict,
  toSubmissionMediaId,
} from './moderationSubmissionStore';
import type { ModerationItemType, ModerationVerdict } from './types';

// A detach verdict is only actionable when the item is a proposal — that's
// the content that owes a decision-process attachment. Post/user detaches
// would need their own model surface; if Checkstep ever returns a detach
// policy against those, we still create a flag (so the item is hidden and ops
// is notified), but the detach step is a no-op rather than a silent failure.
const detachContentByItemType = async ({
  itemType,
  itemId,
}: {
  itemType: ModerationItemType;
  itemId: string;
}): Promise<void> => {
  if (itemType === 'proposal') {
    await detachProposalForModeration({ proposalId: itemId });
  }
};

const writeContentFlagged = (flag: ModerationFlag, tx: DbClient) =>
  writeOutboxEvent({
    eventName: Events.contentFlagged.name,
    payload: Events.contentFlagged.schema.parse({
      itemType: flag.itemType,
      itemId: flag.itemId,
      moderationFlagId: flag.id,
    }),
    db: tx,
  });

/**
 * Applies a parsed provider verdict against the database. The real wiring of
 * `applyModerationVerdict`: looks up the open flag, creates/confirms/dismisses
 * via the flag store, and records `content/flagged` with the flag write so the
 * author notification fires. On a detach verdict (child exploitation / terrorism by default) the
 * item is also detached from its process (today proposals only). Called by
 * the webhook handler.
 */
export const recordModerationVerdict = (
  verdict: ModerationVerdict,
): Promise<ApplyModerationVerdictResult> =>
  applyModerationVerdict(verdict, {
    recordTaskVerdict: ({ itemType, itemId, roundId, mediaId, ...patch }) =>
      recordSubmissionVerdict({
        itemType,
        itemId,
        mediaId: toSubmissionMediaId(mediaId),
        roundId,
        ...patch,
      }),
    findOpenFlag: findOpenModerationFlag,
    createFlag: (input) =>
      db.transaction(async (tx) => {
        const result = await createAutomatedFlag(input, tx);
        if (result.created) {
          await writeContentFlagged(result.flag, tx);
        }
        return result;
      }),
    markFlagged: (flagId, patch) =>
      db.transaction(async (tx) => {
        const flag = await markFlagFlagged(flagId, patch, tx);
        if (flag) {
          await writeContentFlagged(flag, tx);
        }
        return flag;
      }),
    markDismissed: markFlagDismissed,
    detachContent: detachContentByItemType,
  });
