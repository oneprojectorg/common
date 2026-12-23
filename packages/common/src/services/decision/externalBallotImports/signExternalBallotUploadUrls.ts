import type { z } from 'zod';

import { signStorageUploadUrl } from '../../../utils/signStorageUploadUrl';
import { assertExternalBallotBatchAccess } from '../externalBallotBatches/externalBallotBatchAuth';
import { assertExternalBallotImportAllowed } from './assertExternalBallotImportAllowed';
import type {
  SignExternalBallotUploadUrlsInput,
  externalBallotUploadUrlsSchema,
} from './schemas';
import { externalBallotImportPathPrefix } from './storage';

/**
 * Signs one upload URL per file under the import's folder, so the browser
 * sends the photos straight to storage. Records nothing: the import and its
 * scans are written by `createExternalBallotImport` once the uploads finish.
 */
export async function signExternalBallotUploadUrls({
  authUserId,
  processInstanceId,
  importId,
  files,
}: SignExternalBallotUploadUrlsInput & { authUserId: string }): Promise<
  z.infer<typeof externalBallotUploadUrlsSchema>
> {
  const { instance } = await assertExternalBallotBatchAccess({
    authUserId,
    processInstanceId,
  });
  await assertExternalBallotImportAllowed(instance);

  const pathPrefix = externalBallotImportPathPrefix({
    processInstanceId,
    importId,
  });
  const items = await Promise.all(
    files.map(async ({ name }) => ({
      name,
      ...(await signStorageUploadUrl({ pathPrefix, fileName: name })),
    })),
  );

  return { items };
}
