'use client';

import {
  ALLOWED_UPLOAD_MIME_TYPES,
  IMAGE_UPLOAD_SIZE_LIMIT,
  isAllowedUploadMimeType,
} from '@op/common/client';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

const ACCEPTED_IMAGE_LABEL = ALLOWED_UPLOAD_MIME_TYPES.filter((type) =>
  type.startsWith('image/'),
)
  .map((type) => type.split('/')[1]?.toUpperCase())
  .join(', ');

/**
 * Returns a check with the same rules as `useProfileImageUpload`. For a file
 * that the upload rejects, it shows a toast and returns false.
 */
export function useCoverFileCheck() {
  const t = useTranslations();

  return (file: File) => {
    if (
      !isAllowedUploadMimeType(file.type) ||
      !file.type.startsWith('image/')
    ) {
      toast.error(t('unsupportedFileType', { types: ACCEPTED_IMAGE_LABEL }));
      return false;
    }

    if (file.size > IMAGE_UPLOAD_SIZE_LIMIT) {
      toast.error(
        t('fileTooLarge', {
          size: Math.floor(IMAGE_UPLOAD_SIZE_LIMIT / 1024 / 1024),
        }),
      );
      return false;
    }

    return true;
  };
}
