import { db, eq } from '@op/db/client';
import { decisionExternalBallotImports } from '@op/db/schema';

import { NotFoundError } from '../../../utils/error';

/**
 * Records that the reading workflow is done with an import. Gives the auth
 * user of the admin who uploaded it, null once their account is gone.
 *
 * For the reading workflow: it checks no access, so no router may call it.
 * The caller broadcasts `Channels.decisionExternalBallotScans` after it.
 */
export async function finishExternalBallotImport({
  importId,
}: {
  importId: string;
}): Promise<{ uploadedByAuthUserId: string | null }> {
  const [finished] = await db
    .update(decisionExternalBallotImports)
    .set({ finishedAt: new Date().toISOString() })
    .where(eq(decisionExternalBallotImports.id, importId))
    .returning({
      uploadedByProfileId: decisionExternalBallotImports.uploadedByProfileId,
    });

  if (!finished) {
    throw new NotFoundError('External ballot import', importId);
  }

  const uploader = finished.uploadedByProfileId
    ? await db.query.users.findFirst({
        where: { profileId: finished.uploadedByProfileId },
        columns: { authUserId: true },
      })
    : undefined;

  return { uploadedByAuthUserId: uploader?.authUserId ?? null };
}
