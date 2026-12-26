'use client';

import { BannerImageField } from '@op/sense/BannerImageField';
import { FieldTitle } from '@op/sense/Field';

import { useTranslations } from '@/lib/i18n';

import { useCoverFileCheck } from '../useCoverFileCheck';
import type { ProjectCover } from './flow';

const COVER_TITLE_ID = 'project-cover-title';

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
  const isCoverFileAccepted = useCoverFileCheck();

  const selectFile = (file: File) => {
    if (!isCoverFileAccepted(file)) {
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
