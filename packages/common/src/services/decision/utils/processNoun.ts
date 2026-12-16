import { PROCESS_TYPES, type ProcessType } from '../schemas/createInstance';
import type { DevelopPlaceholder } from '../schemas/instanceData';
import type { PhaseRules } from '../schemas/types';
import { collectsProposals, isSubmitPhase } from './phaseSettings';

/**
 * What a process calls the thing people send in. Each value is an ICU
 * `select` key: a UI string branches on it to say the whole phrase in each
 * language (articles and plurals included), never by splicing a word in.
 * `letter` is a letter of intent.
 */
export const PROCESS_NOUNS = [
  'idea',
  'proposal',
  'letter',
  'application',
  'submission',
] as const;

export type ProcessNoun = (typeof PROCESS_NOUNS)[number];

/** `intake` is the first Submissions phase's noun, `developed` the noun after a Development phase. */
export type ProcessNounStage = 'intake' | 'developed';

interface NounPhase {
  phaseId: string;
  rules?: PhaseRules;
}

interface NounInstance {
  templateId?: string;
  phases?: readonly NounPhase[];
  developPlaceholder?: DevelopPlaceholder;
}

const COMPOSED_TEMPLATE_PREFIX = 'composed:';

/** The noun for a process type, before a phase is involved. */
export function getProcessNoun({
  type,
  hasDevelopment,
  stage,
}: {
  type: ProcessType | null;
  hasDevelopment: boolean;
  stage: ProcessNounStage;
}): ProcessNoun {
  const isIntake = hasDevelopment && stage === 'intake';

  switch (type) {
    case 'pb':
      return isIntake ? 'idea' : 'proposal';
    case 'grant':
      return isIntake ? 'letter' : 'application';
    default:
      return 'submission';
  }
}

/**
 * The noun for a saved process, and for one of its phases when `phaseId` is
 * given. Without a phase (or for a phase it doesn't know) it is the first
 * Submissions phase's noun.
 */
export function getInstanceProcessNoun(
  instance: NounInstance,
  phaseId?: string,
): ProcessNoun {
  const phases = instance.phases ?? [];
  const developmentIndex = getDevelopmentIndex(
    phases,
    instance.developPlaceholder,
  );
  const phaseIndex =
    phaseId === undefined
      ? -1
      : phases.findIndex((phase) => phase.phaseId === phaseId);

  return getProcessNoun({
    type: getProcessType(instance.templateId),
    hasDevelopment: developmentIndex !== -1,
    stage:
      developmentIndex !== -1 && phaseIndex >= developmentIndex
        ? 'developed'
        : 'intake',
  });
}

/** The type the wizard created the process with; `null` for a process made from a template. */
export function getProcessType(templateId?: string): ProcessType | null {
  if (!templateId?.startsWith(COMPOSED_TEMPLATE_PREFIX)) {
    return null;
  }

  const type = templateId.slice(COMPOSED_TEMPLATE_PREFIX.length);

  return PROCESS_TYPES.find((candidate) => candidate === type) ?? null;
}

/**
 * Where the second intake starts: the first phase after the first
 * Submissions phase that takes entries in (a Development phase, or a second
 * Submissions phase such as full applications after letters of intent), or
 * the phase the develop placeholder sits in front of. -1 when there is none.
 */
function getDevelopmentIndex(
  phases: readonly NounPhase[],
  placeholder?: DevelopPlaceholder,
): number {
  const intakeIndex = phases.findIndex(isSubmitPhase);

  if (intakeIndex === -1) {
    return -1;
  }

  const candidates = [
    phases.findIndex(
      (phase, index) => index > intakeIndex && collectsProposals(phase),
    ),
    placeholder
      ? phases.findIndex((phase) => phase.phaseId === placeholder.beforePhaseId)
      : -1,
  ].filter((index) => index > intakeIndex);

  return candidates.length === 0 ? -1 : Math.min(...candidates);
}
