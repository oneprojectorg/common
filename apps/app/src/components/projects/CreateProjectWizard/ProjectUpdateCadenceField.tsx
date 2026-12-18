'use client';

import { Button } from '@op/sense/Button';
import { LuClock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

export type UpdateCadenceMonths = 1 | 3 | 6;

export function ProjectUpdateCadenceField({
  cadenceMonths,
  onChangeRequest,
  disabled,
}: {
  cadenceMonths: UpdateCadenceMonths;
  /** Called when the person asks to change how often stewards post updates. */
  onChangeRequest: () => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tShared = useTranslations();

  return (
    <div className="flex items-center gap-2">
      <LuClock className="size-4 shrink-0" aria-hidden />
      <p className="text-sm text-muted-foreground">
        {t('updatesCadenceDescription', { months: cadenceMonths })}
      </p>
      <Button
        variant="ghost"
        size="sm"
        aria-label={t('updatesChangeAction')}
        disabled={disabled}
        onClick={onChangeRequest}
        className="ms-auto shrink-0"
      >
        {tShared('Change')}
      </Button>
    </div>
  );
}
