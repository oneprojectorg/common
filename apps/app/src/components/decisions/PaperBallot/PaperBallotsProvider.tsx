'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import {
  type ReactNode,
  createContext,
  use,
  useCallback,
  useMemo,
  useState,
} from 'react';

import { PrintBallotsDialog } from './PrintBallotsDialog';

interface PaperBallots {
  processInstanceId: string;
  isTabSelected: boolean;
  setIsTabSelected: (isSelected: boolean) => void;
  openPrintDialog: () => void;
}

interface PrintFlow {
  /** A new id starts a new flow, which drops the sheets of the last print. */
  id: number;
  isDialogOpen: boolean;
}

const PaperBallotsContext = createContext<PaperBallots | null>(null);

/** Null when the reader cannot print paper ballots here. */
export const usePaperBallots = () => use(PaperBallotsContext);

/**
 * Owns the print dialog and the paper ballots tab of one decision, so the
 * button in the page header and the list of batches open the same dialog.
 * Render it for admins only. It provides nothing while the flag is off.
 */
export const PaperBallotsProvider = ({
  processInstanceId,
  children,
}: {
  processInstanceId: string;
  children: ReactNode;
}) => {
  const isEnabled = useFeatureFlag('paper-ballots');
  const [isTabSelected, setIsTabSelected] = useState(false);
  const [printFlow, setPrintFlow] = useState<PrintFlow>({
    id: 0,
    isDialogOpen: false,
  });

  const openPrintDialog = useCallback(() => {
    setPrintFlow(({ id }) => ({ id: id + 1, isDialogOpen: true }));
  }, []);

  const handleTabSelectedChange = useCallback((isSelected: boolean) => {
    setIsTabSelected(isSelected);

    if (!isSelected) {
      setPrintFlow(({ id }) => ({ id: id + 1, isDialogOpen: false }));
    }
  }, []);

  const paperBallots = useMemo(
    () => ({
      processInstanceId,
      isTabSelected,
      setIsTabSelected: handleTabSelectedChange,
      openPrintDialog,
    }),
    [
      processInstanceId,
      isTabSelected,
      handleTabSelectedChange,
      openPrintDialog,
    ],
  );

  return (
    <PaperBallotsContext value={isEnabled ? paperBallots : null}>
      {children}
      {isEnabled ? (
        <PrintBallotsDialog
          key={printFlow.id}
          processInstanceId={processInstanceId}
          open={printFlow.isDialogOpen}
          onOpenChange={(isDialogOpen) =>
            setPrintFlow((flow) => ({ ...flow, isDialogOpen }))
          }
          onPrinted={() => setIsTabSelected(true)}
        />
      ) : null}
    </PaperBallotsContext>
  );
};
