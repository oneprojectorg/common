'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { usePaperBallots } from './PaperBallotsProvider';
import { canPrintBallots } from './ballotPrintOptions';

/**
 * Opens the print dialog. It renders nothing outside a `PaperBallotsProvider`
 * that allows paper ballots, and nothing while the decision cannot print.
 */
export const PrintBallotsAction = () => {
  const paperBallots = usePaperBallots();

  if (!paperBallots) {
    return null;
  }

  return (
    <APIErrorBoundary fallbacks={{ default: () => null }}>
      <Suspense fallback={null}>
        <PrintBallotsActionSuspense
          processInstanceId={paperBallots.processInstanceId}
          onOpen={paperBallots.openPrintDialog}
        />
      </Suspense>
    </APIErrorBoundary>
  );
};

const PrintBallotsActionSuspense = ({
  processInstanceId,
  onOpen,
}: {
  processInstanceId: string;
  onOpen: () => void;
}) => {
  const t = useTranslations('paperBallot');
  const [options] = trpc.decision.getExternalBallotOptions.useSuspenseQuery({
    processInstanceId,
  });

  if (!canPrintBallots(options)) {
    return null;
  }

  return (
    <Button variant="outline" className="w-full sm:w-auto" onClick={onOpen}>
      {t('printBallotsAction')}
    </Button>
  );
};
