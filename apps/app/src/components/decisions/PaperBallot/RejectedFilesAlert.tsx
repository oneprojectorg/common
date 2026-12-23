'use client';

import { Alert, AlertDescription } from '@op/sense/Alert';
import { LuCircleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/** Says how many picked files were left out, and what can be added. */
export const RejectedFilesAlert = ({ count }: { count: number }) => {
  const t = useTranslations('paperBallot');

  return (
    <div role="status" className="contents">
      {count > 0 ? (
        <Alert variant="warning" role="note">
          <LuCircleAlert aria-hidden />
          <AlertDescription>{t('filesRejected', { count })}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
};
