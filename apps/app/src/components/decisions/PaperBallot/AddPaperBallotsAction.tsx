'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { usePaperBallots } from './PaperBallotsProvider';

/**
 * Opens "Add paper ballots", or the upload still unfinished. It renders
 * nothing outside a `PaperBallotsProvider` that allows paper ballots, and
 * nothing while the decision takes none back.
 */
export const AddPaperBallotsAction = () => {
  const paperBallots = usePaperBallots();

  if (!paperBallots) {
    return null;
  }

  return (
    <APIErrorBoundary fallbacks={{ default: () => null }}>
      <Suspense fallback={null}>
        <AddPaperBallotsActionSuspense
          processInstanceId={paperBallots.processInstanceId}
          onOpen={paperBallots.openAddDialog}
        />
      </Suspense>
    </APIErrorBoundary>
  );
};

const AddPaperBallotsActionSuspense = ({
  processInstanceId,
  onOpen,
}: {
  processInstanceId: string;
  onOpen: (openImportId: string | null) => void;
}) => {
  const t = useTranslations('paperBallot');
  const [[options, openImport]] = trpc.useSuspenseQueries((t) => [
    t.decision.getExternalBallotOptions({ processInstanceId }),
    t.decision.getOpenExternalBallotImport({ processInstanceId }),
  ]);

  // Uploads take the same gate as a print (`getExternalBallotRules`).
  if (options.blocker !== null) {
    return null;
  }

  return (
    <Button
      className="w-full sm:w-auto"
      onClick={() => onOpen(openImport?.id ?? null)}
    >
      {t('addPaperBallotsAction')}
    </Button>
  );
};
