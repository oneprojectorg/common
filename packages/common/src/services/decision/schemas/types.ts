/**
 * Decision schema definition types.
 */
import type { JSONSchema7 } from 'json-schema';
import { z } from 'zod';

import type { SelectionPipeline } from '../selectionPipeline/types';
import type { FormJsonSchema } from '../types';

/** Form hints keyed by field name, such as `'ui:widget'`; nested fields nest. */
export type UiSchema = { [key: string]: string | boolean | UiSchema };

/**
 * Phase behavior rules
 */
export interface VoterEnrolmentRule {
  /** The attestation text sent verbatim; the voter affirms it. */
  attestation: string;
  /** The voter's address must resolve to one of the decision's boundaries. */
  boundary?: boolean;
}

export type VoterEnrolmentStep = 'awaiting_address' | 'awaiting_agree';

/** Every outcome of a voter address lookup; `resolved` is the only pass. */
export const VOTER_ADDRESS_RESOLUTION_STATUSES = [
  'resolved',
  'not_found',
  'lookup_failed',
  'outside',
] as const;

export type VoterAddressResolutionStatus =
  (typeof VOTER_ADDRESS_RESOLUTION_STATUSES)[number];

/** The phase's enrolment rule plus where the caller stands in it. */
export interface VoterEnrolmentStatus {
  /** The attestation text the voter affirms, verbatim. */
  attestation: string;
  /** The voter's address must resolve to one of the decision's boundaries. */
  boundary: boolean;
  status: 'enrolled' | VoterEnrolmentStep;
}

export interface PhaseRules {
  proposals?: {
    submit?: boolean;
    edit?: boolean;
    /** @deprecated Superseded by `reviews.submit`; kept only as its read fallback. */
    review?: boolean;
    /** Allows the development of new proposals from existing proposals. */
    develop?: boolean;
    defaults?: {
      hidden?: boolean;
    };
  };
  voting?: {
    submit?: boolean;
    edit?: boolean;
    /** Undefined = no limit (distinct from 0, which would block all voting). */
    maxVotesPerMember?: number;
    /** In the unit of `voterCostField`. Read through `getVoterBudget`. */
    voterBudget?: number;
    /** Key of the template field a selection costs the voter; `budget` when unset. Read through `getVoterCostField`. */
    voterCostField?: string;
    /** Persists ballot order as a rank. Read through `isRankedVoting`. */
    ranked?: boolean;
    /** An admin can issue ballots that voters fill in outside Common. Read through `allowsExternalBallots`. */
    externalBallots?: boolean;
    /** Registration before the first vote; absent = no enrolment step. Read through `getVoterEnrolment`. */
    enrolment?: VoterEnrolmentRule;
  };
  comments?: {
    /** Unlike its siblings this defaults to TRUE — see `allowsComments`. */
    submit?: boolean;
  };
  advancement?: {
    method: 'date' | 'manual';
    endDate?: string;
    /** Absent means true: only `false` lets the pipeline's selection attach as the phase advances. */
    needsApproval?: boolean;
  };
  /** Review enablement + settings; read via `isReviewPhase` / `getPhaseReviewSettings`. */
  reviews?: PhaseReviewSettings;
  results?: {
    /** Read through `getResultsDisplay`. */
    display?: ResultsDisplay;
  };
}

export type PhaseRulesSectionPatch<Section> = {
  [Key in keyof Section]?: Section[Key] | null;
};

type PhaseRulesSections = Required<PhaseRules>;

/**
 * Changes to a phase's stored rules: a rule left out stays as stored and `null` removes it.
 * `voting.enrolment` is one rule, set or removed whole.
 */
export type PhaseRulesPatch = {
  [Name in keyof PhaseRulesSections]?:
    | (Name extends 'proposals'
        ? PhaseRulesSectionPatch<
            Omit<PhaseRulesSections['proposals'], 'defaults'>
          > & {
            defaults?: PhaseRulesSectionPatch<
              NonNullable<PhaseRulesSections['proposals']['defaults']>
            > | null;
          }
        : PhaseRulesSectionPatch<PhaseRulesSections[Name]>)
    | null;
};

/** How a results phase shows what was selected: the titles alone, or the full entries. */
export const RESULTS_DISPLAYS = ['titles', 'full'] as const;

export type ResultsDisplay = (typeof RESULTS_DISPLAYS)[number];

/**
 * A phase definition within a decision schema.
 * Each phase is a self-contained unit with its own config and optional selection pipeline.
 *
 * Phase type is inferred from position: first = initial, last = final, others = intermediate.
 */
export interface PhaseDefinition {
  id: string;
  name: string;
  description?: string;

  /** Phase behavior rules */
  rules: PhaseRules;

  /** Filter/reduce pipeline for advancing proposals to next phase */
  selectionPipeline?: SelectionPipeline;

  /** Optional per-phase settings form (use `default` in schema properties) */
  settings?: JSONSchema7 & { ui?: UiSchema };

  /** Phase-specific rubric; overrides the schema-level `rubricTemplate`. */
  rubricTemplate?: FormJsonSchema;
}

/**
 * Process-level configuration that applies across all phases.
 */
export interface ProposalCategory {
  id: string;
  label: string;
  description: string;
}

export const REVIEWS_POLICIES = [
  /** Every candidate reviewer reviews each proposal. */
  'full_coverage',
  /** Each proposal gets exactly one reviewer, balanced and deterministic. */
  'single_reviewer',
  /** No reviewer is assigned. Escape hatch for processes whose assignments are created manually in the backend (config-only, no Process Builder control). */
  'none',
] as const;

export type ReviewsPolicy = (typeof REVIEWS_POLICIES)[number];

/** Coverage policy applied when neither phase rules nor legacy config set one. */
export const DEFAULT_REVIEWS_POLICY: ReviewsPolicy = 'full_coverage';

export const REVIEWS_SCOPES = ['all', 'by_category'] as const;

export type ReviewsScope = (typeof REVIEWS_SCOPES)[number];

/** Reviewer responsibility scope applied when phase rules don't set one. */
export const DEFAULT_REVIEWS_SCOPE: ReviewsScope = 'all';

/**
 * `PhaseRules.reviews` shape — single source for the interface, the API
 * encoder, and the resolved `ReviewSettings`.
 */
export const phaseReviewSettingsSchema = z.object({
  /** Enablement, like `voting.submit`. */
  submit: z.boolean().optional(),
  /**
   * What each reviewer is responsible for. Absent = `'all'` (any reviewer may
   * review any submission). `'by_category'` scopes reviewers to assigned
   * categories.
   */
  scope: z.enum(REVIEWS_SCOPES).optional(),
  /**
   * How proposals are distributed to reviewers within `scope`. Absent =
   * `'full_coverage'`. See `REVIEWS_POLICIES` for the meaning of each value.
   */
  policy: z.enum(REVIEWS_POLICIES).optional(),
  allowRevisions: z.boolean().optional(),
  /**
   * Offers the always-anonymous feedback-to-author field; `false` removes
   * the channel rather than de-anonymizing it.
   */
  anonymousFeedback: z.boolean().optional(),
  /**
   * The phase's submitted reviews are open: visible to peer reviewers while
   * the phase is current, and to reviewers in later phases afterwards.
   */
  openReviews: z.boolean().optional(),
});

export type PhaseReviewSettings = z.infer<typeof phaseReviewSettingsSchema>;

export interface ProcessConfig {
  hideBudget?: boolean;
  categories?: ProposalCategory[];
  requireCategorySelection?: boolean;
  allowMultipleCategories?: boolean;
  organizeByCategories?: boolean;
  requireCollaborativeProposals?: boolean;
  isPrivate?: boolean;
  /** `null` in an update removes the stored target. */
  expectedParticipants?: number | null;
  expectedProposals?: number | null;
  reviewsPolicy?: ReviewsPolicy;
  reviewsAllowRevisions?: boolean;
  reviewsAnonymousFeedback?: boolean;
}

/**
 * A decision schema definition - defines the phases of a decision process.
 */
export interface DecisionSchemaDefinition {
  id: string;
  /** Semantic version (e.g., "1.0.0") */
  version: string;
  name: string;
  description?: string;

  /** Process-level configuration */
  config?: ProcessConfig;

  /** Proposal template (JSON Schema) */
  proposalTemplate?: FormJsonSchema;

  /** Rubric template (JSON Schema defining evaluation criteria) */
  rubricTemplate?: FormJsonSchema;

  /** Phase definitions */
  phases: [PhaseDefinition, ...PhaseDefinition[]];
}
