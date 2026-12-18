import { useProfileImageUpload } from '@/hooks/useProfileImageUpload';
import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { useRef } from 'react';
import { LuChevronDown, LuImage, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PendingIcon } from './PendingIcon';
import { PendingStatus } from './PendingStatus';
import { useNotBuiltYet } from './useNotBuiltYet';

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

  const { upload, isUploading } = useProfileImageUpload({
    profileId: project.profileId,
    imageType: 'banner',
    // saveProfileImage registers no project channel, so refresh here.
    onSuccess: () => utils.projects.get.invalidate({ slug: project.slug }),
  });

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
        if (file) {
          void upload(file);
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
