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

import { AddPaperBallotsFlow } from './AddPaperBallotsFlow';
import { PrintBallotsDialog } from './PrintBallotsDialog';

interface PaperBallots {
  processInstanceId: string;
  isTabSelected: boolean;
  setIsTabSelected: (isSelected: boolean) => void;
  openPrintDialog: () => void;
  /** Opens "Add paper ballots": the given unfinished import, or a new one. */
  openAddDialog: (openImportId: string | null) => void;
  /** First sheet of the first batch printed from this page; null before a print. */
  firstPrintedSheetNumber: number | null;
}

interface PrintFlow {
  /** A new id starts a new flow, which drops the sheets of the last print. */
  id: number;
  isDialogOpen: boolean;
}

interface AddFlow extends PrintFlow {
  openImportId: string | null;
}

const PaperBallotsContext = createContext<PaperBallots | null>(null);

/** Null when the reader cannot print paper ballots here. */
export const usePaperBallots = () => use(PaperBallotsContext);

/**
 * Owns the print dialog, the "Add paper ballots" dialogs and the paper
 * ballots tab of one decision, so the buttons in the page header and in the
 * tab open the same dialogs.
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
  const [firstPrintedSheetNumber, setFirstPrintedSheetNumber] = useState<
    number | null
  >(null);
  const [printFlow, setPrintFlow] = useState<PrintFlow>({
    id: 0,
    isDialogOpen: false,
  });

  const [addFlow, setAddFlow] = useState<AddFlow>({
    id: 0,
    isDialogOpen: false,
    openImportId: null,
  });

  const openPrintDialog = useCallback(() => {
    setPrintFlow(({ id }) => ({ id: id + 1, isDialogOpen: true }));
  }, []);

  const openAddDialog = useCallback((openImportId: string | null) => {
    setAddFlow(({ id }) => ({ id: id + 1, isDialogOpen: true, openImportId }));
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
      openAddDialog,
      firstPrintedSheetNumber,
    }),
    [
      processInstanceId,
      isTabSelected,
      handleTabSelectedChange,
      openPrintDialog,
      openAddDialog,
      firstPrintedSheetNumber,
    ],
  );

  return (
    <PaperBallotsContext value={isEnabled ? paperBallots : null}>
      {children}
      {isEnabled && addFlow.id > 0 ? (
        <AddPaperBallotsFlow
          key={addFlow.id}
          processInstanceId={processInstanceId}
          openImportId={addFlow.openImportId}
          open={addFlow.isDialogOpen}
          onOpenChange={(isDialogOpen) =>
            setAddFlow((flow) => ({ ...flow, isDialogOpen }))
          }
        />
      ) : null}
      {isEnabled ? (
        <PrintBallotsDialog
          key={printFlow.id}
          processInstanceId={processInstanceId}
          open={printFlow.isDialogOpen}
          onOpenChange={(isDialogOpen) =>
            setPrintFlow((flow) => ({ ...flow, isDialogOpen }))
          }
          onPrinted={(batch) => {
            setFirstPrintedSheetNumber(
              (first) => first ?? batch.firstBallotNumber,
            );
            setIsTabSelected(true);
          }}
        />
      ) : null}
    </PaperBallotsContext>
  );
};
