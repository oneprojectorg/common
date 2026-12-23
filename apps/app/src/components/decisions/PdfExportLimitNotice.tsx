'use client';

import { LuTriangleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PDF_EXPORT_MAX_PROPOSALS } from './usePrintProposalsRun';

export const PdfExportLimitNotice = () => {
  const t = useTranslations();

  return (
    <p
      className="flex items-center gap-1 text-label text-warning-muted-foreground"
      aria-live="polite"
    >
      <LuTriangleAlert aria-hidden />
      {t('decisions.proposals.exportPdfLimitNotice', {
        max: PDF_EXPORT_MAX_PROPOSALS,
      })}
    </p>
  );
};
