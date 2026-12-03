'use client';

import { formatDateRange } from '@/utils/formatting';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { useLocale } from 'next-intl';
import type { ReactNode } from 'react';
import { LuArrowRight } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import type { PendingReorder } from './phaseReorderPlan';

export function ReorderDatesDialog({
  isOpen,
  pending,
  onConfirm,
  onCancel,
}: {
  isOpen: boolean;
  pending: PendingReorder | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('decisions.processAdmin.phaseReorder');
  const locale = useLocale();

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          onCancel();
        }
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {t.rich('datesTitle', {
              name: pending?.moved.name || t('unnamedPhase'),
              phase: bdi,
            })}
          </DialogTitle>
          <DialogDescription>{t('datesDescription')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 px-6 py-4">
          <ul className="flex flex-col gap-4">
            {pending?.shifts.map(({ phase, from, to }) => (
              <li key={phase.id} className="flex flex-col gap-1">
                <span className="text-label font-strong">
                  <bdi>{phase.name || t('unnamedPhase')}</bdi>
                </span>
                <span className="flex flex-wrap items-center gap-2 text-label">
                  <span className="text-muted-foreground">
                    {formatDateRange(from.startDate, from.endDate, locale, {
                      withYear: true,
                    })}
                  </span>
                  <LuArrowRight
                    className="size-3.5 shrink-0 text-muted-foreground rtl:-scale-x-100"
                    aria-hidden
                  />
                  <span className="sr-only">{t('datesChangeTo')}</span>
                  <span className="font-strong">
                    {formatDateRange(to.startDate, to.endDate, locale, {
                      withYear: true,
                    })}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {pending && pending.unchanged > 0 ? (
            <p className="text-label text-muted-foreground">
              {t('datesUnchanged', { count: pending.unchanged })}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            {t('keepOrder')}
          </Button>
          <Button onClick={onConfirm}>{t('updateDates')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;
