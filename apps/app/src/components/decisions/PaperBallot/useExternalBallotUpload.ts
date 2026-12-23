'use client';

import { trpc } from '@op/api/client';
import { MAX_EXTERNAL_BALLOT_SCAN_FILES_PER_CALL } from '@op/common/client';
import { logger } from '@op/logging/client';
import { useCallback, useState } from 'react';

import {
  type ExternalBallotUploadSource,
  type UploadableFile,
  chunk,
} from './externalBallotUploadFiles';

export interface FileUpload {
  id: string;
  name: string;
  /** 0 to 1. */
  progress: number;
  isDone: boolean;
}

/** How many files go to storage at once. */
const PARALLEL_UPLOADS = 4;

/**
 * Sends photos to an import: signs an upload URL per file, puts each file to
 * storage with its progress, then records the files as scans, which starts
 * the reading. Returns the new scans' ids, or null when anything failed; the
 * failure is logged and `hasFailed` is set for the dialog to say so.
 */
export const useExternalBallotUpload = (processInstanceId: string) => {
  const signUrls = trpc.decision.signExternalBallotUploadUrls.useMutation();
  const createImport = trpc.decision.createExternalBallotImport.useMutation();
  const [uploads, setUploads] = useState<FileUpload[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const { mutateAsync: sign } = signUrls;
  const { mutateAsync: create } = createImport;

  const upload = useCallback(
    async ({
      importId,
      files,
      source,
    }: {
      importId: string;
      files: UploadableFile[];
      source: ExternalBallotUploadSource;
    }): Promise<string[] | null> => {
      const queued = files.map((file) => ({
        ...file,
        uploadId: crypto.randomUUID(),
      }));
      const setProgress = (id: string, progress: number, isDone = false) =>
        setUploads((current) =>
          current.map((item) =>
            item.id === id ? { ...item, progress, isDone } : item,
          ),
        );

      setUploads(
        queued.map(({ file, uploadId }) => ({
          id: uploadId,
          name: file.name,
          progress: 0,
          isDone: false,
        })),
      );
      setIsUploading(true);
      setHasFailed(false);

      try {
        const scanIds: string[] = [];

        for (const run of chunk(
          queued,
          MAX_EXTERNAL_BALLOT_SCAN_FILES_PER_CALL,
        )) {
          const { items } = await sign({
            processInstanceId,
            importId,
            files: run.map(({ file, contentType }) => ({
              name: file.name,
              contentType,
              size: file.size,
            })),
          });
          // The URLs come back in the order of the files.
          const signed = run.map((file, index) => ({
            ...file,
            target: items[index],
          }));

          await runInParallel(signed, PARALLEL_UPLOADS, async (item) => {
            if (!item.target) {
              throw new Error('No upload URL was signed for a file');
            }

            await putFile(item.target.signedUrl, item.file, (progress) =>
              setProgress(item.uploadId, progress),
            );
            setProgress(item.uploadId, 1, true);
          });

          const created = await create({
            processInstanceId,
            importId,
            source,
            files: signed.flatMap(({ target, contentType }) =>
              target ? [{ storagePath: target.storagePath, contentType }] : [],
            ),
          });
          scanIds.push(...created.scanIds);
        }

        return scanIds;
      } catch (error) {
        logger.error('Could not upload the paper ballot photos', { error });
        setHasFailed(true);
        return null;
      } finally {
        setIsUploading(false);
      }
    },
    [processInstanceId, sign, create],
  );

  const reset = useCallback(() => {
    setUploads([]);
    setHasFailed(false);
  }, []);

  return { upload, uploads, isUploading, hasFailed, reset };
};

/** Puts a file to a signed storage URL, reporting the share sent. */
const putFile = (
  url: string,
  file: File,
  onProgress: (progress: number) => void,
) =>
  new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('Content-Type', file.type);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(event.loaded / event.total);
      }
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
      } else {
        reject(new Error(`The upload failed with status ${request.status}`));
      }
    };
    request.onerror = () => reject(new Error('The upload failed'));
    request.send(file);
  });

/** Runs `task` on every item, at most `limit` at a time. */
const runInParallel = async <T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<void>,
) => {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;

      if (item !== undefined) {
        await task(item);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
};
