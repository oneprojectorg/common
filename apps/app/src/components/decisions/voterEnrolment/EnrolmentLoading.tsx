'use client';

import { DialogTitle } from '@op/sense/Dialog';
import { Spinner } from '@op/sense/Spinner';

import { useTranslations } from '@/lib/i18n';

export const EnrolmentLoading = () => {
  const t = useTranslations('decisions.voterEnrolment');

  return (
    <div className="flex flex-col items-center gap-4 px-6 py-12">
      <DialogTitle className="sr-only">{t('loadingTitle')}</DialogTitle>
      <Spinner aria-hidden className="size-6 text-muted-foreground" />
    </div>
  );
};
