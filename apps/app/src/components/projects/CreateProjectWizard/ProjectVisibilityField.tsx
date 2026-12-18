'use client';

import { Button } from '@op/sense/Button';
import type { IconType } from 'react-icons';
import { LuGlobe, LuLock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

export type ProjectVisibility = 'public' | 'private';

const VISIBILITY_ICONS: Record<ProjectVisibility, IconType> = {
  public: LuGlobe,
  private: LuLock,
};

export function ProjectVisibilityField({
  visibility,
  onChangeRequest,
  disabled,
}: {
  visibility: ProjectVisibility;
  /** Called when the person asks to change who can see the project. */
  onChangeRequest: () => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tShared = useTranslations();
  const Icon = VISIBILITY_ICONS[visibility];
  const copy: Record<
    ProjectVisibility,
    { label: string; description: string }
  > = {
    public: {
      label: t('visibilityPublicLabel'),
      description: t('visibilityPublicDescription'),
    },
    private: {
      label: t('visibilityPrivateLabel'),
      description: t('visibilityPrivateDescription'),
    },
  };

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="inline-flex items-center gap-1.5 text-sm font-strong">
        <Icon className="size-4" aria-hidden />
        {copy[visibility].label}
      </span>
      <span className="text-sm text-muted-foreground">
        {copy[visibility].description}
      </span>
      <Button
        variant="ghost"
        size="sm"
        aria-label={t('visibilityChangeAction')}
        disabled={disabled}
        onClick={onChangeRequest}
        className="ms-auto"
      >
        {tShared('Change')}
      </Button>
    </div>
  );
}
