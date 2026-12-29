'use client';

import { formatDate } from '@/utils/formatting';
import type { DecisionPhase } from '@op/api/encoders';
import { Card, CardContent, CardHeader, CardTitle } from '@op/sense/Card';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import { type ReactNode, useId } from 'react';
import { LuCalendarClock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PhaseDateRangeField } from './PhaseDateRangeField';
import type { AdminPhaseKind } from './adminPhaseKind';
import type { PhaseWindow } from './usePhaseDraft';

export function PhaseWindowCard({
  kind,
  value,
  saved,
  earlierPhases,
  disabled,
  isEndDateMissing = false,
  isPickerOpen,
  onPickerOpenChange,
  onChange,
}: {
  kind: AdminPhaseKind;
  value: PhaseWindow;
  saved: PhaseWindow;
  earlierPhases: DecisionPhase[];
  disabled: boolean;
  /** Set when a save was tried on a range that has no end day. */
  isEndDateMissing?: boolean;
  isPickerOpen?: boolean;
  onPickerOpenChange?: (open: boolean) => void;
  onChange: (value: PhaseWindow) => void;
}) {
  const locale = useLocale();
  const t = useTranslations('decisions.processAdmin');
  const title =
    kind === 'Results' ? t('phaseWindowResults') : t('phaseWindowDates');
  const titleId = useId();
  const hintId = useId();
  const hint = kind === 'Results' ? t('phaseWindowResultsHint') : null;
  const previousPhase = earlierPhases.at(-1);

  return (
    <SettingsCard title={title} titleId={titleId}>
      <PhaseDateRangeField
        labelId={titleId}
        placeholder={t('phaseDatesPlaceholder')}
        endPlaceholder={t('phaseDatesEndPlaceholder')}
        startPrompt={t('phaseDatesPickStart')}
        endPrompt={t('phaseDatesPickEnd')}
        errorMessage={isEndDateMissing ? t('phaseDatesEndMissing') : undefined}
        value={value}
        saved={saved}
        earlierWindows={earlierPhases}
        describedBy={hint ? hintId : undefined}
        disabled={disabled}
        open={isPickerOpen}
        onOpenChange={onPickerOpenChange}
        onChange={onChange}
      />
      {hint ? (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {previousPhase ? (
        <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
          <LuCalendarClock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 wrap-anywhere">
            {previousPhase.endDate
              ? t.rich('previousPhaseEnds', {
                  phaseName: previousPhase.name ?? previousPhase.phaseId,
                  date: formatDate(previousPhase.endDate, locale, {
                    month: 'short',
                    day: 'numeric',
                  }),
                  name: (chunks) => <bdi>{chunks}</bdi>,
                })
              : t.rich('previousPhaseNoEndDate', {
                  phaseName: previousPhase.name ?? previousPhase.phaseId,
                  name: (chunks) => <bdi>{chunks}</bdi>,
                })}
          </span>
        </p>
      ) : null}
    </SettingsCard>
  );
}

/**
 * The cards on a phase's edit page hold forms, so they take a roomier inset
 * than Sense's 16px default: 24px around the edges and between the title and
 * what's under it.
 */
export const PHASE_CARD_CLASS_NAME =
  'shadow-none [--card-spacing:--spacing(6)]';

export function SettingsCard({
  title,
  titleId,
  contentClassName,
  children,
}: {
  title: string;
  titleId?: string;
  contentClassName?: string;
  children: ReactNode;
}) {
  return (
    <Card className={PHASE_CARD_CLASS_NAME}>
      <CardHeader>
        <CardTitle id={titleId} className="text-label">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className={cn('flex flex-col gap-2', contentClassName)}>
        {children}
      </CardContent>
    </Card>
  );
}
