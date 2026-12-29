'use client';

import { EXTERNAL_BALLOT_SCAN_CONTENT_TYPES } from '@op/common/client';
import { APP_NAME } from '@op/core';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { FileDropZone } from '@op/sense/FileDropZone';
import { LuCamera } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { RejectedFilesAlert } from './RejectedFilesAlert';
import type { ExternalBallotUploadSource } from './externalBallotUploadFiles';
import { usePhotoPickers } from './usePhotoPickers';

/**
 * The first step of "Add paper ballots": take one photo with the camera, or
 * choose (or drop) several photos or a scanner's PDF.
 */
export const ChoosePhotosDialog = ({
  open,
  onOpenChange,
  rejectedCount,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Files of the last pick that cannot be added. */
  rejectedCount: number;
  onPick: (files: File[], source: ExternalBallotUploadSource) => void;
}) => {
  const t = useTranslations('paperBallot');
  const { openCamera, inputs } = usePhotoPickers(onPick);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:w-140 sm:max-w-dialog">
        <DialogHeader>
          <DialogTitle>{t('addPaperBallotsTitle')}</DialogTitle>
          <DialogDescription>
            {t('addPaperBallotsDescription', { appName: APP_NAME })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Button
              variant="outline"
              className="h-auto flex-col gap-4 bg-muted px-6 py-6 font-normal whitespace-normal"
              onClick={openCamera}
            >
              <span className="flex size-20 items-center justify-center rounded-full bg-background">
                <LuCamera
                  className="size-10 stroke-1 text-muted-foreground"
                  aria-hidden
                />
              </span>
              <span className="flex flex-col items-center gap-1 text-center">
                <span className="font-strong">{t('takePhotoOption')}</span>
                <span className="text-muted-foreground">
                  {t('takePhotoHint')}
                </span>
              </span>
            </Button>
            <FileDropZone
              acceptedFileTypes={[...EXTERNAL_BALLOT_SCAN_CONTENT_TYPES]}
              onSelectFiles={(files) => onPick(files, 'library')}
              label={
                <span className="font-strong">{t('choosePhotosOption')}</span>
              }
              description={t('choosePhotosHint')}
            />
          </div>
          <RejectedFilesAlert count={rejectedCount} />
          {inputs}
        </div>
      </DialogContent>
    </Dialog>
  );
};
