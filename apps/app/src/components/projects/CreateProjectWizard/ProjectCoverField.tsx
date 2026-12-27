'use client';

import { Button } from '@op/sense/Button';
import { FieldTitle } from '@op/sense/Field';
import { useRef } from 'react';
import { LuImagePlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useCoverFileCheck } from '../useCoverFileCheck';
import type { ProjectCover } from './flow';

const COVER_TITLE_ID = 'project-cover-title';
const COVER_FILE_TYPES = 'image/png,image/jpeg,image/webp,image/gif';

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
  const isCoverFileAccepted = useCoverFileCheck();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openFilePicker = () => fileInputRef.current?.click();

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
      {cover ? (
        <>
          <img
            src={cover.previewUrl}
            alt=""
            className="aspect-21/9 w-full rounded-lg border object-cover"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {t('coverShownHint')}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={openFilePicker}
              >
                {t('coverChangeAction')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={removeCover}
              >
                {tShared('Remove')}
              </Button>
            </div>
          </div>
        </>
      ) : (
        <Button
          variant="bare"
          disabled={disabled}
          onClick={openFilePicker}
          className="flex aspect-21/9 h-auto w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-input bg-muted p-6 whitespace-normal hover:border-ring focus-visible:border-ring"
        >
          <span className="flex size-10 items-center justify-center rounded-md border bg-background text-foreground">
            <LuImagePlus className="size-5" aria-hidden />
          </span>
          <span className="text-base font-strong text-primary">
            {t('coverAddTitle')}
          </span>
          <span className="text-sm text-muted-foreground">
            {t('coverAddDescription')}
          </span>
        </Button>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept={COVER_FILE_TYPES}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) {
            selectFile(file);
          }
        }}
      />
    </div>
  );
}
