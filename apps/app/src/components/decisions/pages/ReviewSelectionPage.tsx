import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { type InstancePhaseData, type ProcessInstance } from '@op/api/encoders';
import {
  getPhaseRubricTemplate,
  getRubricScoringInfo,
  isLastPhase,
  templateCollectsBudget,
} from '@op/common/client';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { DecisionHero } from '../DecisionHero';
import { ProposalsLoadError } from '../ProposalsLoadError';
import {
  ReviewSelectionList,
  ReviewSelectionListSkeleton,
} from '../ReviewSelection/ReviewSelectionList';

export function ReviewSelectionPage({
  instance,
  previousPhaseId,
}: {
  instance: ProcessInstance;
  /** Phase whose proposals + review aggregates we're shortlisting from. */
  previousPhaseId: string;
}) {
  const t = useTranslations('decisions');
  const phases = instance.instanceData?.phases ?? [];
  const previousPhase = phases.find(
    (phase): phase is InstancePhaseData => phase.phaseId === previousPhaseId,
  );

  // Match the loaded table's column set so the skeleton doesn't flash an
  // extra Score column that shifts away when Suspense resolves.
  const rubricTemplate = instance.instanceData
    ? getPhaseRubricTemplate(instance.instanceData, previousPhaseId)
    : null;
  const showScore = rubricTemplate
    ? getRubricScoringInfo(rubricTemplate).criteria.some((c) => c.scored)
    : false;

  // Read outside the list's Suspense, so the skeleton has the same columns.
  const [{ formSchema }] =
    trpc.decision.getEffectiveProposalForm.useSuspenseQuery({
      processInstanceId: instance.id,
      phaseId: previousPhaseId,
    });

  // No budget key in the proposal form means the process collects no
  // budgets, so the column would only ever show "—".
  const showBudget = templateCollectsBudget(formSchema?.schema);

  // Confirming the last phase publishes results rather than advancing anyone,
  // which changes both the hero's promise and the footer the list renders.
  const isFinalPhase = isLastPhase(instance.currentStateId, phases);

  return (
    <div className="min-h-full pt-8">
      <div className="mx-auto flex max-w-3xl flex-col items-center justify-center gap-4 px-4 pb-8">
        <DecisionHero
          title={previousPhase?.headline ?? t('reviewsCompleteBadge')}
          description={
            <p>
              {isFinalPhase
                ? t('confirmWinnersHeading')
                : t('selectAdvancingHeading')}
            </p>
          }
        />
      </div>

      <div className="flex w-full justify-center border-t bg-white">
        <div className="w-full p-4 sm:p-8">
          <APIErrorBoundary
            fallbacks={{ default: () => <ProposalsLoadError /> }}
          >
            <Suspense
              fallback={
                <ReviewSelectionListSkeleton
                  showScore={showScore}
                  showBudget={showBudget && !isFinalPhase}
                />
              }
            >
              <ReviewSelectionList
                instance={instance}
                previousPhaseId={previousPhaseId}
                showBudget={showBudget}
                isFinalPhase={isFinalPhase}
              />
            </Suspense>
          </APIErrorBoundary>
        </div>
      </div>
    </div>
  );
}
