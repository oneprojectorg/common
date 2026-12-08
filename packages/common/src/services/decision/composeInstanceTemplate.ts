import { ValidationError } from '../../utils';
import { getPresetRules } from './getPresetRules';
import type {
  CreateInstanceInput,
  InstancePhaseInput,
  PhaseKind,
  ProcessType,
} from './schemas/createInstance';
import type { DecisionInstanceData } from './schemas/instanceData';
import type {
  DecisionSchemaDefinition,
  PhaseDefinition,
  ProcessConfig,
} from './schemas/types';
import type { SelectionPipeline } from './selectionPipeline/types';

export const COMPOSED_TEMPLATE_VERSION = '1.0.0';

// Platform admin shows the template name as the process type.
const TYPE_LABEL: Record<ProcessType, string> = {
  grant: 'Grant',
  pb: 'Participatory budgeting',
  other: 'Custom',
};

// Without a pipeline nothing carries over, and an admin picks what does.
const PIPELINE_BY_KIND: Record<PhaseKind, SelectionPipeline | undefined> = {
  submissions: { version: '1.0.0', blocks: [] },
  review: undefined,
  voting: undefined,
  results: undefined,
};

type PhaseStepInput = InstancePhaseInput & { kind: PhaseKind };

/** Leaves out the develop step: it is not a phase (see `getDevelopStepIndex`). */
export function composeInstanceTemplate(
  draft: CreateInstanceInput,
): DecisionSchemaDefinition {
  const phases = draft.phases.filter(isPhaseStep);
  const last = phases.length - 1;
  const [head, ...tail] = withUniqueIds(phases).map((phase, index) =>
    composePhase({ ...phase, isLast: index === last }),
  );

  if (!head) {
    throw new ValidationError('A process needs at least one phase', {
      phases: 'Add a phase',
    });
  }

  return {
    ...processLevel(draft),
    phases: [head, ...tail],
  };
}

/**
 * Position of the draft's develop step, which is also the position of the
 * composed phase it goes in front of; `-1` when the draft has none.
 */
export function getDevelopStepIndex(
  steps: readonly InstancePhaseInput[],
): number {
  if (steps.filter((step) => step.kind === 'develop').length > 1) {
    throw new ValidationError('A process can have only one develop step', {
      phases: 'Remove the second develop step',
    });
  }

  const index = steps.findIndex((step) => step.kind === 'develop');

  if (index !== -1 && index === steps.length - 1) {
    throw new ValidationError('The develop step cannot be the last step', {
      phases: 'Add a phase after the develop step',
    });
  }

  return index;
}

/** The "start from scratch" choice: no phases until the admin adds one. */
export function blankInstanceData(
  draft: CreateInstanceInput,
): DecisionInstanceData {
  const { id, version, name, config } = processLevel(draft);

  return {
    templateId: id,
    templateVersion: version,
    templateName: name,
    config,
    phases: [],
  };
}

export const composedTemplateId = ({
  type,
}: Pick<CreateInstanceInput, 'type'>): string => `composed:${type}`;

function processLevel(draft: CreateInstanceInput) {
  const config: ProcessConfig = { hideBudget: draft.type === 'other' };

  return {
    id: composedTemplateId(draft),
    version: COMPOSED_TEMPLATE_VERSION,
    name: TYPE_LABEL[draft.type],
    config,
  };
}

function composePhase({
  kind,
  name,
  id,
  isLast,
}: PhaseStepInput & { id: string; isLast: boolean }): PhaseDefinition {
  const selectionPipeline = PIPELINE_BY_KIND[kind];

  return {
    id,
    name,
    rules: getPresetRules(kind),
    // Nothing advances out of the last phase.
    ...(!isLast && selectionPipeline && { selectionPipeline }),
  };
}

// A kind can repeat (ideas, then built-up proposals), and ids must not.
function withUniqueIds(
  phases: readonly PhaseStepInput[],
): Array<PhaseStepInput & { id: string }> {
  const seen = new Map<PhaseKind, number>();

  return phases.map((phase) => {
    const count = (seen.get(phase.kind) ?? 0) + 1;
    seen.set(phase.kind, count);

    return {
      ...phase,
      id: count === 1 ? phase.kind : `${phase.kind}-${count}`,
    };
  });
}

function isPhaseStep(step: InstancePhaseInput): step is PhaseStepInput {
  return step.kind !== 'develop';
}
