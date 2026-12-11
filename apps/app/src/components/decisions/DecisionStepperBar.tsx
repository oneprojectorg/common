import { type ProcessPhase } from '@op/api/encoders';

import { DecisionProcessStepper } from '@/components/decisions/DecisionProcessStepper';

import type { DevelopPlaceholderState } from './developPlaceholder';

interface DecisionStepperBarProps {
  phases: ProcessPhase[];
  currentStateId: string;
  instanceId: string;
  /** Decision slug the admin lands on after an advance. Omit to stay on the current page. */
  decisionSlug?: string;
  isAdmin?: boolean;
  /** Names the skipped placeholder in the advance confirmation. Omit when the process has none. */
  developPlaceholder?: DevelopPlaceholderState | null;
}

/**
 * The white phase-stepper bar that hangs below the decision header. Shared by
 * both DecisionHeader variants so the wrapper markup lives in one place.
 */
export function DecisionStepperBar({
  phases,
  currentStateId,
  instanceId,
  decisionSlug,
  isAdmin,
  developPlaceholder,
}: DecisionStepperBarProps) {
  return (
    <div className="flex flex-col overflow-x-auto sm:items-center">
      <div className="w-fit rounded-b border border-t-0 bg-white px-12 py-4 sm:px-32">
        <DecisionProcessStepper
          phases={phases}
          currentStateId={currentStateId}
          instanceId={instanceId}
          decisionSlug={decisionSlug}
          isAdmin={isAdmin}
          developPlaceholder={developPlaceholder}
          className="mx-auto"
        />
      </div>
    </div>
  );
}
