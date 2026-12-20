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
  description,
  onChangeRequest,
  disabled,
}: {
  visibility: ProjectVisibility;
  /** The sentence after the label. Omit for the one about a single project. */
  description?: string;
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
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-background px-4 py-3 text-base sm:flex-nowrap">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="font-strong">{copy[visibility].label}</span>
      {/* Below `sm` the sentence takes its own row under the tag and Change. */}
      <p className="order-last basis-full text-sm text-muted-foreground sm:order-none sm:flex-1 sm:basis-auto">
        {description ?? copy[visibility].description}
      </p>
      <Button
        variant="ghost"
        size="sm"
        aria-label={t('visibilityChangeAction')}
        disabled={disabled}
        onClick={onChangeRequest}
        className="ms-auto -me-2 shrink-0 text-primary sm:ms-0"
      >
        {tShared('Change')}
      </Button>
    </div>
  );
}
