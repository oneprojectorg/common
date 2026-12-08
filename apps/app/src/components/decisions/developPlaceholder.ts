import type { ProcessInstance } from '@op/api/encoders';
import { getDevelopPlaceholder } from '@op/common/client';

export type DevelopPlaceholderState = NonNullable<
  ReturnType<typeof getDevelopPlaceholder>
>;

export type PhaseTimelineItem<Phase> =
  | { kind: 'phase'; phase: Phase }
  | { kind: 'developPlaceholder'; isSkipped: boolean };

/** The instance's develop placeholder, or `null` when it has none to show. */
export function getInstanceDevelopPlaceholder(
  instance: Pick<ProcessInstance, 'instanceData' | 'currentStateId'>,
): DevelopPlaceholderState | null {
  return getDevelopPlaceholder({
    phases: instance.instanceData?.phases ?? [],
    currentPhaseId: instance.currentStateId ?? null,
    developPlaceholder: instance.instanceData?.developPlaceholder,
  });
}

/**
 * The phases in order, with the develop placeholder in front of its anchor
 * phase. The placeholder is not a phase, so index logic keeps reading `phases`.
 */
export function getPhaseTimelineItems<Phase>({
  phases,
  getPhaseId,
  developPlaceholder,
}: {
  phases: readonly Phase[];
  getPhaseId: (phase: Phase) => string;
  developPlaceholder: DevelopPlaceholderState | null;
}): PhaseTimelineItem<Phase>[] {
  return phases.flatMap((phase): PhaseTimelineItem<Phase>[] =>
    developPlaceholder && getPhaseId(phase) === developPlaceholder.beforePhaseId
      ? [
          {
            kind: 'developPlaceholder',
            isSkipped: developPlaceholder.isSkipped,
          },
          { kind: 'phase', phase },
        ]
      : [{ kind: 'phase', phase }],
  );
}
