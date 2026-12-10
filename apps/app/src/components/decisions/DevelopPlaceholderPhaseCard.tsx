'use client';

import type { ProcessNoun } from '@op/common/client';
import { Badge } from '@op/sense/Badge';
import { PhaseCard } from '@op/sense/PhaseCard';
import { LuClock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/** The develop placeholder's row in an admin's phase timeline. */
export function DevelopPlaceholderPhaseCard({
  isSkipped,
  isDraft,
  noun,
}: {
  isSkipped: boolean;
  /** A draft says when the step arrives; a launched process says its dates are to come. */
  isDraft: boolean;
  noun: ProcessNoun;
}) {
  const t = useTranslations('decisions');

  return (
    <PhaseCard
      state={isSkipped ? 'skipped' : 'upcoming'}
      name={t('developPlaceholderName', { noun })}
      badge={<DevelopPlaceholderBadge isSkipped={isSkipped} />}
      caption={t(getDevelopPlaceholderCaptionKey({ isSkipped, isDraft }))}
    />
  );
}

/** The line under the develop placeholder's name, as a `decisions` key. */
export function getDevelopPlaceholderCaptionKey({
  isSkipped,
  isDraft,
}: {
  isSkipped: boolean;
  isDraft: boolean;
}):
  | 'developPlaceholderSkippedHint'
  | 'developPlaceholderAvailableSoon'
  | 'developPlaceholderDatesToCome' {
  if (isSkipped) {
    return 'developPlaceholderSkippedHint';
  }
  return isDraft
    ? 'developPlaceholderAvailableSoon'
    : 'developPlaceholderDatesToCome';
}

export function DevelopPlaceholderBadge({ isSkipped }: { isSkipped: boolean }) {
  const t = useTranslations('decisions');

  if (isSkipped) {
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
