import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { toast } from '@op/sense/Toast';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { LuChevronDown, LuImage, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { uploadProjectCover } from '../CreateProjectWizard/uploadProjectCover';
import { useNotBuiltYet } from '../notBuiltYet';
import { useCoverFileCheck } from '../useCoverFileCheck';
import { PendingIcon } from './PendingIcon';
import { PendingStatus } from './PendingStatus';

/**
 * Adds or changes the cover photo while the cover band is in edit mode.
 * Remove photo is not built: no procedure clears a profile's header image.
 */
export const ProjectCoverControl = ({
  project,
}: {
  project: ProjectWithAccess;
}) => {
  const t = useTranslations('projects.edit');
  const utils = trpc.useUtils();
  const showNotBuiltYet = useNotBuiltYet();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const tShared = useTranslations();
  const isCoverFileAccepted = useCoverFileCheck();

  const uploadCover = useMutation({
    mutationFn: (file: File) =>
      uploadProjectCover({
        client: utils.client,
        profileId: project.profileId,
        file,
      }),
    onSuccess: () => {
      // saveProfileImage registers no project channel, so refresh here.
      void utils.projects.get.invalidate({ slug: project.slug });
    },
    onError: (error) => {
      logger.error('Failed to save the cover photo of a project', {
        error,
        projectId: project.id,
      });
      toast.error(tShared('Something went wrong'));
    },
  });
  const isUploading = uploadCover.isPending;

  const openFilePicker = () => {
    if (!isUploading) {
      fileInputRef.current?.click();
    }
  };

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="image/*"
      hidden
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file && isCoverFileAccepted(file)) {
          uploadCover.mutate(file);
        }
      }}
    />
  );

  if (!project.headerImage) {
    return (
      <>
        {fileInput}
        <PendingStatus isPending={isUploading} label={t('savingStatus')} />
        <Button
          variant="outline"
          aria-busy={isUploading || undefined}
          onClick={openFilePicker}
        >
          <PendingIcon isPending={isUploading}>
            <LuImage aria-hidden data-icon="inline-start" />
          </PendingIcon>
          {t('addCoverAction')}
        </Button>
      </>
    );
  }

  return (
    <>
      {fileInput}
      <PendingStatus isPending={isUploading} label={t('savingStatus')} />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="outline" aria-busy={isUploading || undefined} />
          }
        >
          <PendingIcon isPending={isUploading}>
            <LuImage aria-hidden data-icon="inline-start" />
          </PendingIcon>
          {t('coverMenuAction')}
          <LuChevronDown aria-hidden data-icon="inline-end" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem disabled={isUploading} onClick={openFilePicker}>
            <LuImage aria-hidden />
            {t('changePhotoAction')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => showNotBuiltYet('page_cover_remove')}
          >
            <LuX aria-hidden />
            {t('removePhotoAction')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};
