import { and, db, eq, inArray, sql } from '@op/db/client';
import {
  decisionExternalBallotImports,
  decisionExternalBallotScans,
} from '@op/db/schema';
import { Events, event } from '@op/events';

import { NotFoundError, ValidationError } from '../../../utils/error';
import { getIndividualProfileId } from '../../access';
import { assertExternalBallotBatchAccess } from '../externalBallotBatches/externalBallotBatchAuth';
import { lockProcessInstanceOrThrow } from '../lockProcessInstance';
import { assertExternalBallotImportAllowed } from './assertExternalBallotImportAllowed';
import type {
  CreateExternalBallotImportInput,
  CreatedExternalBallotImport,
} from './schemas';
import { externalBallotImportPathPrefix } from './storage';

/**
 * Records the uploaded files of one "Add paper ballots" action: the import,
 * and one `pending` scan per file (the workflow adds a scan per further page
 * of a PDF). A second call with the same `importId` adds its files to that
 * import; a repeated file is recorded once. Then starts the reading workflow.
 */
export async function createExternalBallotImport({
  authUserId,
  processInstanceId,
  importId,
  files,
}: Omit<CreateExternalBallotImportInput, 'source'> & {
  authUserId: string;
}): Promise<CreatedExternalBallotImport> {
  await assertExternalBallotBatchAccess({ authUserId, processInstanceId });

  const pathPrefix = externalBallotImportPathPrefix({
    processInstanceId,
    importId,
  });
  const storagePaths = [...new Set(files.map((file) => file.storagePath))];

  // A path outside the folder the URLs were signed for is another file.
  if (storagePaths.some((path) => !path.startsWith(pathPrefix))) {
    throw new ValidationError(
      'A file was not uploaded to this import. Upload it again.',
    );
  }

  const uploadedByProfileId = await getIndividualProfileId(authUserId);

  const created = await db.transaction(async (tx) => {
    const locked = await lockProcessInstanceOrThrow({
      db: tx,
      instanceId: processInstanceId,
    });
    await assertExternalBallotImportAllowed(
      { id: processInstanceId, ...locked },
      tx,
    );

    await tx
      .insert(decisionExternalBallotImports)
      .values({
        id: importId,
        processInstanceId,
        uploadedByProfileId,
        fileCount: 0,
      })
      .onConflictDoNothing({ target: decisionExternalBallotImports.id });

    // An id of another decision's import is not one to add to.
    const existing = await tx.query.decisionExternalBallotImports.findFirst({
      where: { id: importId, processInstanceId },
      columns: { id: true },
    });

    if (!existing) {
      throw new NotFoundError('External ballot import', importId);
    }

    // A retried call sends the same paths; they keep their first scans.
    await tx
      .insert(decisionExternalBallotScans)
      .values(
        storagePaths.map((storagePath) => ({
          importId,
          processInstanceId,
          storagePath,
          pageIndex: 0,
          status: 'pending' as const,
        })),
      )
      .onConflictDoNothing({
        target: [
          decisionExternalBallotScans.storagePath,
          decisionExternalBallotScans.pageIndex,
        ],
      });

    const scans = await tx
      .select({
        id: decisionExternalBallotScans.id,
        storagePath: decisionExternalBallotScans.storagePath,
      })
      .from(decisionExternalBallotScans)
      .where(
        and(
          eq(decisionExternalBallotScans.importId, importId),
          eq(decisionExternalBallotScans.pageIndex, 0),
          inArray(decisionExternalBallotScans.storagePath, storagePaths),
        ),
      );
    // Counted from the rows, so a retried call does not count a file twice.
    const [ballotImport] = await tx
      .update(decisionExternalBallotImports)
      .set({
        fileCount: sql`(
          select count(*)::int from ${decisionExternalBallotScans}
          where ${decisionExternalBallotScans.importId} = ${importId}
            and ${decisionExternalBallotScans.pageIndex} = 0
        )`,
      })
      .where(eq(decisionExternalBallotImports.id, importId))
      .returning();

    if (!ballotImport) {
      throw new NotFoundError('External ballot import', importId);
    }

    const scanIdByPath = new Map(
      scans.map((scan) => [scan.storagePath, scan.id]),
    );

    return {
      ballotImport,
      scanIds: storagePaths.flatMap((path) => scanIdByPath.get(path) ?? []),
    };
  });

  // After the commit, so the workflow finds the rows.
  await event.send({
    name: Events.externalBallotImportCreated.name,
    data: { processInstanceId, importId, scanIds: created.scanIds },
  });

  const { ballotImport } = created;

  return {
    import: {
      id: ballotImport.id,
      processInstanceId: ballotImport.processInstanceId,
      uploadedByProfileId: ballotImport.uploadedByProfileId,
      fileCount: ballotImport.fileCount,
      finishedAt: ballotImport.finishedAt,
      createdAt: ballotImport.createdAt,
    },
    scanIds: created.scanIds,
  };
}
