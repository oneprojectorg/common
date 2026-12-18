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
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-background px-4 py-3 text-base sm:flex-nowrap">
      <LuClock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      {/* Below `sm` the sentence takes its own row under the icon and Change. */}
      <p className="order-last basis-full text-base text-foreground sm:order-none sm:flex-1 sm:basis-auto">
        {t('updatesCadenceDescription', { months: cadenceMonths })}
      </p>
      <Button
        variant="ghost"
        size="sm"
        aria-label={t('updatesChangeAction')}
        disabled={disabled}
        onClick={onChangeRequest}
        className="ms-auto -me-2 shrink-0 text-primary sm:ms-0"
      >
        {tShared('Change')}
      </Button>
    </div>
  );
}
