'use client';

import { useEffect, useState } from 'react';

import { BulkUploadDialog } from './BulkUploadDialog';
import { ChoosePhotosDialog } from './ChoosePhotosDialog';
import { type SinglePhoto, SinglePhotoDialog } from './SinglePhotoDialog';
import {
  type ExternalBallotUploadMode,
  type ExternalBallotUploadSource,
  getExternalBallotUploadMode,
  selectUploadableFiles,
} from './externalBallotUploadFiles';
import { useExternalBallotUpload } from './useExternalBallotUpload';

type Step = 'choose' | ExternalBallotUploadMode;

/**
 * One "Add paper ballots": choose photos, upload them to one import, then
 * review them one at a time (a photo from the camera) or as a list. Mount it
 * again for the next import.
 */
export const AddPaperBallotsFlow = ({
  processInstanceId,
  openImportId,
  open,
  onOpenChange,
}: {
  processInstanceId: string;
  /** An unfinished import to add to; it opens as the list. Null starts a new one. */
  openImportId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const [importId] = useState(() => openImportId ?? crypto.randomUUID());
  const [step, setStep] = useState<Step>(openImportId ? 'bulk' : 'choose');
  const [photo, setPhoto] = useState<SinglePhoto | null>(null);
  const [rejectedCount, setRejectedCount] = useState(0);
  const { upload, uploads, isUploading, hasFailed } =
    useExternalBallotUpload(processInstanceId);
  const previewUrl = photo?.previewUrl;

  useEffect(
    () => () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    },
    [previewUrl],
  );

  const addPhotos = async (
    files: File[],
    source: ExternalBallotUploadSource,
  ) => {
    const { accepted, rejectedCount: rejected } = selectUploadableFiles(files);
    setRejectedCount(rejected);
    const [first] = accepted;

    if (!first) {
      return;
    }

    // The list stays the list; a photo added to it is one more row.
    const mode =
      step === 'bulk'
        ? 'bulk'
        : getExternalBallotUploadMode({ files: accepted, source });
    setStep(mode);

    if (mode === 'bulk') {
      await upload({ importId, files: accepted, source });
      return;
    }

    const nextPreviewUrl = URL.createObjectURL(first.file);
    setPhoto({ previewUrl: nextPreviewUrl, scanId: null });
    const scanIds = await upload({ importId, files: accepted, source });
    const [scanId] = scanIds ?? [];

    if (scanId) {
      setPhoto((current) =>
        current?.previewUrl === nextPreviewUrl
          ? { ...current, scanId }
          : current,
      );
    }
  };

  const onPick = (files: File[], source: ExternalBallotUploadSource) =>
    void addPhotos(files, source);

  return (
    <>
      <ChoosePhotosDialog
        open={open && step === 'choose'}
        onOpenChange={onOpenChange}
        rejectedCount={rejectedCount}
        onPick={onPick}
      />
      {photo ? (
        <SinglePhotoDialog
          processInstanceId={processInstanceId}
          open={open && step === 'single'}
          onOpenChange={onOpenChange}
          photo={photo}
          uploads={uploads}
          hasUploadFailed={hasFailed}
          onPick={onPick}
        />
      ) : null}
      <BulkUploadDialog
        processInstanceId={processInstanceId}
        importId={importId}
        open={open && step === 'bulk'}
        onOpenChange={onOpenChange}
        uploads={uploads}
        isUploading={isUploading}
        hasUploadFailed={hasFailed}
        rejectedCount={rejectedCount}
        onPick={onPick}
      />
    </>
  );
};
