import type { ProcessInstance } from '@op/api/encoders';
import {
  type PhasePlaceholderState,
  getDevelopPlaceholder,
} from '@op/common/client';

/** The PostHog flag and early access feature that give a real develop phase. */
export const DEVELOP_PHASE_FEATURE_KEY = 'develop-phase';

export type PhaseTimelineItem<Phase> =
  | { kind: 'phase'; phase: Phase }
  | { kind: 'placeholder'; isSkipped: boolean };

/** The instance's develop placeholder, or `null` when it has none to show. */
export function getInstanceDevelopPlaceholder(
  instance: Pick<ProcessInstance, 'instanceData' | 'currentStateId'>,
): PhasePlaceholderState | null {
  return getDevelopPlaceholder({
    phases: instance.instanceData?.phases ?? [],
    currentPhaseId: instance.currentStateId ?? null,
    developPlaceholder: instance.instanceData?.developPlaceholder,
  });
}

/**
 * The phases in order, with the placeholder in front of its anchor phase. The
 * placeholder is not a phase, so index logic keeps reading `phases`.
 */
export function getPhaseTimelineItems<Phase>({
  phases,
  getPhaseId,
  placeholder,
}: {
  phases: readonly Phase[];
  getPhaseId: (phase: Phase) => string;
  placeholder: PhasePlaceholderState | null;
}): PhaseTimelineItem<Phase>[] {
  return phases.flatMap((phase): PhaseTimelineItem<Phase>[] =>
    placeholder && getPhaseId(phase) === placeholder.beforePhaseId
      ? [
          { kind: 'placeholder', isSkipped: placeholder.isSkipped },
          { kind: 'phase', phase },
        ]
      : [{ kind: 'phase', phase }],
  );
}
