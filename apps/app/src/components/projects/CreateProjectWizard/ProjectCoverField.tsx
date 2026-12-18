'use client';

import {
  ALLOWED_UPLOAD_MIME_TYPES,
  IMAGE_UPLOAD_SIZE_LIMIT,
  isAllowedUploadMimeType,
} from '@op/common/client';
import { BannerImageField } from '@op/sense/BannerImageField';
import { toast } from '@op/sense/Toast';
import { useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

const ACCEPTED_IMAGE_LABEL = ALLOWED_UPLOAD_MIME_TYPES.filter((type) =>
  type.startsWith('image/'),
)
  .map((type) => type.split('/')[1]?.toUpperCase())
  .join(', ');

/**
 * Holds the chosen cover in memory with a local preview. The upload needs the
 * project's profile id, so it runs after the project is created.
 */
export function ProjectCoverField({
  file,
  onChange,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  const t = useTranslations('projects.createWizard');
  const tShared = useTranslations();
  const previewUrl = useObjectUrl(file);

  const selectFile = (next: File) => {
    // The same checks as `useProfileImageUpload`, which runs them before its upload.
    if (
      !isAllowedUploadMimeType(next.type) ||
      !next.type.startsWith('image/')
    ) {
      toast.error(
        tShared('unsupportedFileType', { types: ACCEPTED_IMAGE_LABEL }),
      );
      return;
    }

    if (next.size > IMAGE_UPLOAD_SIZE_LIMIT) {
      toast.error(
        tShared('fileTooLarge', {
          size: Math.floor(IMAGE_UPLOAD_SIZE_LIMIT / 1024 / 1024),
        }),
      );
      return;
    }

    onChange(next);
  };

  return (
    <div className="flex flex-col gap-2">
      <BannerImageField
        value={previewUrl}
        fileName={file?.name}
        accept={ACCEPT}
        copy={{
          label: t('coverLabel'),
          title: t('coverAddTitle'),
          description: t('coverAddDescription'),
          chooseFile: t('coverChooseAction'),
          remove: t('coverRemoveAction'),
        }}
        onSelectFile={selectFile}
        onRemove={() => onChange(null)}
      />
      {file ? (
        <p className="text-sm text-muted-foreground">{t('coverShownHint')}</p>
      ) : null}
    </div>
  );
}

function useObjectUrl(file: File | null): string | undefined {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    if (!file) {
      setUrl(undefined);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);

    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return url;
}
