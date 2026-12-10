import type { ProcessInstance } from '@op/api/encoders';
import {
  type PhasePlaceholderState,
  type ProcessNoun,
  getDevelopPlaceholder,
  getProcessNoun,
  getProcessType,
} from '@op/common/client';

/** The PostHog flag and early access feature that give a real develop phase. */
export const DEVELOP_PHASE_FEATURE_KEY = 'develop-phase';

/** The placeholder's state plus what it develops, which its name follows ("Proposal development"). */
export interface DevelopPlaceholderState extends PhasePlaceholderState {
  noun: ProcessNoun;
}

export type PhaseTimelineItem<Phase> =
  | { kind: 'phase'; phase: Phase }
  | { kind: 'placeholder'; isSkipped: boolean; noun: ProcessNoun };

/** The instance's develop placeholder, or `null` when it has none to show. */
export function getInstanceDevelopPlaceholder(
  instance: Pick<ProcessInstance, 'instanceData' | 'currentStateId'>,
): DevelopPlaceholderState | null {
  const placeholder = getDevelopPlaceholder({
    phases: instance.instanceData?.phases ?? [],
    currentPhaseId: instance.currentStateId ?? null,
    developPlaceholder: instance.instanceData?.developPlaceholder,
  });

  return placeholder
    ? { ...placeholder, noun: getDevelopNoun(instance.instanceData) }
    : null;
}

/** What a process's develop step produces: proposals, applications or submissions. */
export function getDevelopNoun(
  instanceData: { templateId?: string } | undefined,
): ProcessNoun {
  return getProcessNoun({
    type: getProcessType(instanceData?.templateId),
    hasDevelopment: true,
    stage: 'developed',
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
  placeholder: DevelopPlaceholderState | null;
}): PhaseTimelineItem<Phase>[] {
  return phases.flatMap((phase): PhaseTimelineItem<Phase>[] =>
    placeholder && getPhaseId(phase) === placeholder.beforePhaseId
      ? [
          {
            kind: 'placeholder',
            isSkipped: placeholder.isSkipped,
            noun: placeholder.noun,
          },
          { kind: 'phase', phase },
        ]
      : [{ kind: 'phase', phase }],
  );
}
