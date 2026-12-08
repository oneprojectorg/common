'use client';

import { Badge } from '@op/sense/Badge';
import { PhaseCard } from '@op/sense/PhaseCard';
import { LuClock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import type { DevelopPlaceholderState } from './developPlaceholder';

type DevelopPlaceholderStatus = DevelopPlaceholderState['state'];

/** The develop placeholder's row in an admin's phase timeline. */
export function DevelopPlaceholderPhaseCard({
  state,
}: {
  state: DevelopPlaceholderStatus;
}) {
  const t = useTranslations('decisions');

  return (
    <PhaseCard
      state={state}
      name={t('developPlaceholderName')}
      badge={<DevelopPlaceholderBadge state={state} />}
      caption={
        state === 'skipped'
          ? t('developPlaceholderSkippedHint')
          : t('developPlaceholderDescription')
      }
    />
  );
}

export function DevelopPlaceholderBadge({
  state,
}: {
  state: DevelopPlaceholderStatus;
}) {
  const t = useTranslations('decisions');

  if (state === 'skipped') {
    return (
      <Badge variant="secondary">{t('developPlaceholderSkippedLabel')}</Badge>
    );
  }

  return (
    <Badge variant="accent">
      <LuClock data-icon="inline-start" aria-hidden />
      {t('developPlaceholderComingSoonLabel')}
    </Badge>
  );
}
