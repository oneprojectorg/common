'use client';

import {
  ALLOWED_UPLOAD_MIME_TYPES,
  IMAGE_UPLOAD_SIZE_LIMIT,
  isAllowedUploadMimeType,
} from '@op/common/client';
import { BannerImageField } from '@op/sense/BannerImageField';
import { FieldTitle } from '@op/sense/Field';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

import type { ProjectCover } from './flow';

const COVER_TITLE_ID = 'project-cover-title';

const ACCEPTED_IMAGE_LABEL = ALLOWED_UPLOAD_MIME_TYPES.filter((type) =>
  type.startsWith('image/'),
)
  .map((type) => type.split('/')[1]?.toUpperCase())
  .join(', ');

/**
 * Holds the chosen cover in memory with a local preview. The upload needs the
 * project's profile id, so it runs after the project is created. The preview
 * URL is made when the file is picked and revoked when it is replaced or removed.
 */
export function ProjectCoverField({
  cover,
  onChange,
  disabled,
}: {
  cover: ProjectCover | null;
  onChange: (cover: ProjectCover | null) => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tShared = useTranslations();

  const selectFile = (file: File) => {
    // The same checks as `useProfileImageUpload`, which runs them before its upload.
    if (
      !isAllowedUploadMimeType(file.type) ||
      !file.type.startsWith('image/')
    ) {
      toast.error(
        tShared('unsupportedFileType', { types: ACCEPTED_IMAGE_LABEL }),
      );
      return;
    }

    if (file.size > IMAGE_UPLOAD_SIZE_LIMIT) {
      toast.error(
        tShared('fileTooLarge', {
          size: Math.floor(IMAGE_UPLOAD_SIZE_LIMIT / 1024 / 1024),
        }),
      );
      return;
    }

    if (cover) {
      URL.revokeObjectURL(cover.previewUrl);
    }

    onChange({ file, previewUrl: URL.createObjectURL(file) });
  };

  const removeCover = () => {
    if (cover) {
      URL.revokeObjectURL(cover.previewUrl);
    }

    onChange(null);
  };

  return (
    <div
      role="group"
      aria-labelledby={COVER_TITLE_ID}
      className="flex flex-col gap-2"
    >
      <FieldTitle id={COVER_TITLE_ID}>{t('coverLabel')}</FieldTitle>
      <BannerImageField
        value={cover?.previewUrl}
        copy={{
          title: t('coverAddTitle'),
          description: t('coverAddDescription'),
          chooseFile: t('coverChooseAction'),
          remove: t('coverRemoveAction'),
        }}
        onSelectFile={selectFile}
        onRemove={removeCover}
        uploading={disabled}
      />
      {cover ? (
        <p className="text-sm text-muted-foreground">{t('coverShownHint')}</p>
      ) : null}
    </div>
  );
}
