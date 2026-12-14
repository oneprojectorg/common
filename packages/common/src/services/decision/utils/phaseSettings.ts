import type { PhaseRulesPreset } from '../getPresetRules';
import {
  DEFAULT_REVIEWS_POLICY,
  DEFAULT_REVIEWS_SCOPE,
} from '../schemas/types';
import type {
  PhaseReviewSettings,
  PhaseRules,
  ResultsDisplay,
  ReviewsPolicy,
  VoterEnrolmentRule,
} from '../schemas/types';
import {
  type PhasedInstance,
  assertInstancePhase,
  getPhasesOf,
} from './instance';
import { type PhaseSource, getPreviousPhases } from './phaseOrder';

/**
 * Phase-level settings resolution: `rules.<domain>` → legacy `config.*` →
 * defaults. Consumers go through these helpers; nothing reads either location
 * directly. Typed structurally so domain types and the API-encoder
 * `InstanceData` both pass.
 */

interface ReviewPhaseRules {
  reviews?: PhaseReviewSettings;
  proposals?: { review?: boolean };
}

/** The canonical `rules.voting` slice; every voting helper reads through it. */
interface VotingPhase {
  rules?: Pick<PhaseRules, 'voting'>;
}

interface AdvancementPhase {
  rules?: Pick<PhaseRules, 'advancement'>;
}

export function needsSelectionApproval(phase: AdvancementPhase): boolean {
  return phase.rules?.advancement?.needsApproval !== false;
}

/** Reviewing happens in this phase (`reviews.submit`, legacy `proposals.review`). */
export function isReviewPhase(phase: { rules?: ReviewPhaseRules }): boolean {
  return (
    phase.rules?.reviews?.submit ?? phase.rules?.proposals?.review ?? false
  );
}

export function isSubmitPhase(phase: { rules?: PhaseRules }): boolean {
  return phase.rules?.proposals?.submit ?? false;
}

export function isDevelopPhase(phase: { rules?: PhaseRules }): boolean {
  return phase.rules?.proposals?.develop ?? false;
}

export function collectsProposals(phase: { rules?: PhaseRules }): boolean {
  return isSubmitPhase(phase) || isDevelopPhase(phase);
}

/** Reviews in this phase are readable by other reviewers and by later phases. */
export function hasOpenReviews(phase: { rules?: ReviewPhaseRules }): boolean {
  return phase.rules?.reviews?.openReviews ?? false;
}

/**
 * Authors may edit their proposals after submitting them in this phase — the
 * Process Builder's "Proposal editing" toggle.
 */
export function canEditProposals(phase: {
  rules?: { proposals?: { edit?: boolean } };
}): boolean {
  return phase.rules?.proposals?.edit ?? false;
}

export function getResultsDisplay(phase: {
  rules?: Pick<PhaseRules, 'results'>;
}): ResultsDisplay {
  return phase.rules?.results?.display ?? 'full';
}

/** Voting happens in this phase. */
export function isVotingPhase(phase: VotingPhase): boolean {
  return phase.rules?.voting?.submit ?? false;
}

/** A phase with more than one function takes the first match, in the order the process admin uses. */
export function resolvePhaseKind(phase: {
  rules?: PhaseRules;
}): PhaseRulesPreset {
  if (isReviewPhase(phase)) {
    return 'review';
  }
  if (isSubmitPhase(phase)) {
    return 'submissions';
  }
  if (isVotingPhase(phase)) {
    return 'voting';
  }
  if (isDevelopPhase(phase)) {
    return 'develop';
  }
  return 'results';
}

const DEFAULT_VOTER_COST_FIELD = 'budget';

export function getVoterCostField(phase: VotingPhase): string {
  const voterCostField = phase.rules?.voting?.voterCostField?.trim();

  return voterCostField ? voterCostField : DEFAULT_VOTER_COST_FIELD;
}

// Invalid values mean no cap rather than an error.
export function getVoterBudget(phase: VotingPhase): number | undefined {
  const voterBudget = phase.rules?.voting?.voterBudget;

  return typeof voterBudget === 'number' &&
    Number.isFinite(voterBudget) &&
    voterBudget > 0
    ? voterBudget
    : undefined;
}

export function getVoterEnrolment(
  phase: VotingPhase,
): Required<VoterEnrolmentRule> | undefined {
  const attestation = phase.rules?.voting?.enrolment?.attestation?.trim();

  return attestation
    ? {
        attestation,
        boundary: phase.rules?.voting?.enrolment?.boundary === true,
      }
    : undefined;
}

export function isRankedVoting(phase: VotingPhase): boolean {
  return phase.rules?.voting?.ranked === true;
}

/**
 * The phase whose voting rules a ballot of the instance follows: the current
 * phase when it takes votes, or the phase after a develop phase when that
 * phase takes the votes on what was developed. Null in any other phase.
 */
export function getBallotPhase<
  Phase extends { phaseId: string; rules?: PhaseRules },
>(
  instance: PhasedInstance<Phase> & { currentStateId: string | null },
): Phase | null {
  const phases = getPhasesOf(instance);
  const index = phases.findIndex(
    (phase) => phase.phaseId === instance.currentStateId,
  );
  const current = phases[index];

  if (!current) {
    return null;
  }

  if (isVotingPhase(current)) {
    return current;
  }

  const next = phases[index + 1];

  return isDevelopPhase(current) && next && isVotingPhase(next) ? next : null;
}

/** An admin can issue external ballots, such as paper ballots, for the votes of this phase. */
export function allowsExternalBallots(phase: VotingPhase): boolean {
  return phase.rules?.voting?.externalBallots === true;
}

// Invalid values mean no cap, as for `getVoterBudget`.
export function getMaxVotesPerMember(phase: VotingPhase): number | undefined {
  const maxVotesPerMember = phase.rules?.voting?.maxVotesPerMember;

  return typeof maxVotesPerMember === 'number' &&
    Number.isInteger(maxVotesPerMember) &&
    maxVotesPerMember > 0
    ? maxVotesPerMember
    : undefined;
}

/**
 * Participants may comment during this phase — the Process Builder's
 * "Comments" toggle.
 *
 * Defaults to TRUE, unlike every sibling rule: phases configured before this
 * toggle existed carry no `comments` key and all of them allow commenting
 * today, so defaulting to false would retire commenting on every live process.
 */
export function allowsComments(phase: {
  rules?: { comments?: { submit?: boolean } };
}): boolean {
  return phase.rules?.comments?.submit ?? true;
}

/** Whether the instance's current phase takes comments. */
export function areCommentsAllowed({
  phases,
  currentPhaseId,
}: {
  phases: readonly {
    phaseId: string;
    rules?: { comments?: { submit?: boolean } };
  }[];
  currentPhaseId: string | null | undefined;
}): boolean {
  const phase = phases.find((p) => p.phaseId === currentPhaseId);

  // An unresolvable phase falls back to allowed rather than muting a process
  // whose phase list has not caught up.
  return phase ? allowsComments(phase) : true;
}

/** Whether an already-submitted proposal may still be edited. */
export function isPostSubmissionEditingAllowed({
  phases,
  currentPhaseId,
}: {
  phases: readonly {
    phaseId: string;
    rules?: { proposals?: { edit?: boolean } };
  }[];
  currentPhaseId: string | null | undefined;
}): boolean {
  return (
    phases.find((phase) => phase.phaseId === currentPhaseId)?.rules?.proposals
      ?.edit ?? false
  );
}

/**
 * True when any phase enables voting — i.e. the process has (or had) a voting
 * phase. Used to gate voting-only surfaces such as the "My Ballot" results tab.
 */
export function hasVotingPhase(
  phases: readonly { rules?: { voting?: { submit?: boolean } } }[],
): boolean {
  return phases.some(isVotingPhase);
}

/** `PhaseReviewSettings` with defaults applied. */
export type ReviewSettings = Required<
  Pick<
    PhaseReviewSettings,
    | 'submit'
    | 'policy'
    | 'scope'
    | 'allowRevisions'
    | 'anonymousFeedback'
    | 'openReviews'
  >
>;

interface ReviewPhase {
  phaseId: string;
  rules?: ReviewPhaseRules;
}

/** Server: config plus resolved phases; client: wire `instanceData`. */
interface ReviewSettingsSource {
  config?: {
    reviewsPolicy?: ReviewsPolicy;
    reviewsAllowRevisions?: boolean;
    reviewsAnonymousFeedback?: boolean;
  };
  phases?: readonly ReviewPhase[];
}

/** Resolves review settings for `phaseId`; throws if the phase doesn't exist. */
export function getPhaseReviewSettings(
  source: ReviewSettingsSource,
  phaseId: string,
): ReviewSettings {
  const phase = assertInstancePhase({
    instance: { phases: source.phases ?? [] },
    phaseId,
  });
  return reviewSettingsFromPhase(source.config, phase);
}

/**
 * Lenient `getPhaseReviewSettings` for read surfaces: an unresolved or
 * off-list phase falls back to config → defaults instead of throwing.
 */
export function resolveReviewSettings(
  source: ReviewSettingsSource,
  phaseId: string | undefined,
): ReviewSettings {
  const phase = phaseId
    ? source.phases?.find((p) => p.phaseId === phaseId)
    : undefined;
  return reviewSettingsFromPhase(source.config, phase);
}

export function getPreviousReviewPhases<Phase extends ReviewPhase>(
  source: PhaseSource<Phase>,
  phaseId: string,
): Phase[] {
  return getPreviousPhases(source, phaseId).filter(isReviewPhase);
}

/**
 * The most recent review phase at or before the current phase: review
 * assignments stay pinned to their review phase after the instance advances.
 * Falls back to the current phase when no review phase precedes it.
 */
export function resolveReviewPhaseId(instance: {
  currentStateId: string | null;
  phases?: readonly ReviewPhase[];
  instanceData?: { phases?: readonly ReviewPhase[] } | null;
}): string | undefined {
  const phases = getPhasesOf(instance);
  const currentIndex = phases.findIndex(
    (phase) => phase.phaseId === instance.currentStateId,
  );
  const startIndex = currentIndex === -1 ? phases.length - 1 : currentIndex;
  for (let i = startIndex; i >= 0; i--) {
    const phase = phases[i];
    if (phase && isReviewPhase(phase)) {
      return phase.phaseId;
    }
  }
  return instance.currentStateId ?? undefined;
}

function reviewSettingsFromPhase(
  config: ReviewSettingsSource['config'],
  phase: ReviewPhase | undefined,
): ReviewSettings {
  const reviews = phase?.rules?.reviews;

  return {
    submit: phase ? isReviewPhase(phase) : false,
    policy: reviews?.policy ?? config?.reviewsPolicy ?? DEFAULT_REVIEWS_POLICY,
    // Scope is phase-only (no legacy config counterpart), so it resolves from
    // the phase rules or the default.
    scope: reviews?.scope ?? DEFAULT_REVIEWS_SCOPE,
    allowRevisions:
      reviews?.allowRevisions ?? config?.reviewsAllowRevisions ?? true,
    // Defaults on: the field rendered unconditionally before this was wired.
    anonymousFeedback:
      reviews?.anonymousFeedback ?? config?.reviewsAnonymousFeedback ?? true,
    openReviews: phase ? hasOpenReviews(phase) : false,
  };
}
