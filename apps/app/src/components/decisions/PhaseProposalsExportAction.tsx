'use client';

import { useState } from 'react';
import { LuTriangleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ExportProposalDetailsFieldSuspense } from './ExportProposalDetailsFieldSuspense';
import { ExportProposalsDialogFlow } from './ExportProposalsDialogFlow';
import { ProposalsPrint } from './ProposalsPrint';
import {
  DEFAULT_PHASE_EXPORT_SELECTION,
  getPhaseExportInput,
} from './phaseExportSelection';
import {
  PDF_EXPORT_MAX_PROPOSALS,
  type ProposalExportFormat,
  isChoosingProposalExportFields,
  isOverPdfExportLimit,
} from './proposalExportFormat';
import { getProposalScopeInput } from './proposalExportScope';
import {
  isExportRunInProgress,
  useExportProposalsRun,
} from './useExportProposalsRun';
import { useIsPhaseExportEmpty } from './useIsPhaseExportEmpty';
import { usePrintProposalsRun } from './usePrintProposalsRun';

interface PhaseProposalsExportActionProps {
  processInstanceId: string;
  phaseId: string;
  /** The phase's proposals, unfiltered: the export ignores the list's filters. */
  proposalCount: number;
}

export const PhaseProposalsExportAction = ({
  processInstanceId,
  phaseId,
  proposalCount,
}: PhaseProposalsExportActionProps) => {
  const t = useTranslations();
  const [selection, setSelection] = useState(DEFAULT_PHASE_EXPORT_SELECTION);
  const [format, setFormat] = useState<ProposalExportFormat>('csv');
  const isEmpty = useIsPhaseExportEmpty({
    processInstanceId,
    isListEmpty: proposalCount === 0,
  });
  const csvRun = useExportProposalsRun({
    processInstanceId,
    input: getPhaseExportInput({ selection }),
  });
  const isOverPdfLimit = isOverPdfExportLimit({
    proposalScope: selection.proposalScope,
    proposalCount,
  });
  const print = usePrintProposalsRun({
    processInstanceId,
    proposalIds: getProposalScopeInput(selection.proposalScope).proposalIds,
    isOverLimit: isOverPdfLimit,
  });
  const isPdf = format === 'pdf';
  const run = isPdf ? print.run : csvRun;

  return (
    <>
      <ExportProposalsDialogFlow
        processInstanceId={processInstanceId}
        phaseId={phaseId}
        isTriggerDisabled={isEmpty}
        run={run}
        description={t('decisions.proposals.exportPhaseDescription')}
        proposalCount={proposalCount}
        proposalScope={selection.proposalScope}
        onProposalScopeChange={(proposalScope) =>
          setSelection({ ...selection, proposalScope })
        }
        chosenFieldKeys={selection.chosenProposalFieldKeys}
        onChosenFieldKeysChange={(chosenProposalFieldKeys) =>
          setSelection({ ...selection, chosenProposalFieldKeys })
        }
        isChoosingFields={isChoosingProposalExportFields({
          format,
          proposalFieldsChoice: selection.proposalFieldsChoice,
        })}
        format={format}
        onFormatChange={setFormat}
        notice={isPdf && isOverPdfLimit ? <PdfExportLimitNotice /> : null}
      >
        {isPdf ? null : (
          <ExportProposalDetailsFieldSuspense
            processInstanceId={processInstanceId}
            phaseId={phaseId}
            value={selection.proposalFieldsChoice}
            onValueChange={(proposalFieldsChoice) =>
              setSelection({ ...selection, proposalFieldsChoice })
            }
            chosenKeys={selection.chosenProposalFieldKeys}
            hint={t('decisions.proposals.exportProposalFieldsHint')}
            disabled={isExportRunInProgress(run)}
          />
        )}
      </ExportProposalsDialogFlow>
      {print.proposals ? (
        <ProposalsPrint
          proposals={print.proposals}
          onReady={print.handlePrintReady}
        />
      ) : null}
    </>
  );
};

const PdfExportLimitNotice = () => {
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
