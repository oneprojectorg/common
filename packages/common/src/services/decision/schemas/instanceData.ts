/**
 * Instance data creation helpers for DecisionSchemaDefinition templates.
 */
import type { JSONContent } from '@tiptap/core';
import type { JSONSchema7 } from 'json-schema';
import { z } from 'zod';

import type { SchemaMapping } from '../../../schemaMapping';
import { CommonError, ValidationError } from '../../../utils';
import { schemaValidator } from '../schemaValidator';
import type { SelectionPipeline } from '../selectionPipeline/types';
import type { FormJsonSchema } from '../types';
import type { PhaseFormSchemaLink } from './phaseFormSchemas';
import type { UiSchema } from './types';
import type {
  DecisionSchemaDefinition,
  PhaseRules,
  ProcessConfig,
} from './types';

/**
 * Returns true when the current phase is the last (final/results) phase.
 * In the new schema, phase type is inferred from position: the last phase
 * in the array is the final phase.
 */
export function isLastPhase(
  currentStateId: string | null | undefined,
  phases: readonly { phaseId: string }[],
): boolean {
  if (!currentStateId || phases.length === 0) {
    return false;
  }
  return currentStateId === phases[phases.length - 1]?.phaseId;
}

/** Narrows the `instanceData` jsonb column to its phase list. */
export function getInstancePhases(
  instanceData: unknown,
): readonly PhaseInstanceData[] {
  if (
    instanceData === null ||
    typeof instanceData !== 'object' ||
    !('phases' in instanceData)
  ) {
    return [];
  }

  const { phases } = instanceData;

  return Array.isArray(phases) ? phases : [];
}

// Blob phases written before the link table hold their proposal form as `formSchemaId`.
type BlobPhase = PhaseInstanceData & {
  formSchemaId?: string;
  rubricTemplate?: unknown;
};

/**
 * A blob phase has no row, so no link: its pointer goes to
 * `unlistedProposalFormSchemaIds`. Stored rubrics and form keys are dropped,
 * as only links give them.
 */
export const getBlobPhases = (instanceData: unknown): PhaseInstanceData[] =>
  getInstancePhases(instanceData).map(
    ({
      formSchemaId,
      rubricTemplate: _storedRubric,
      ...phase
    }: BlobPhase): PhaseInstanceData =>
      formSchemaId
        ? {
            ...toStoredPhase(phase),
            unlistedProposalFormSchemaIds: [formSchemaId],
          }
        : toStoredPhase(phase),
  );

type LoadedPhaseKey = 'formSchemas' | 'unlistedProposalFormSchemaIds';

/** A phase as phase data stores it: the keys only the phase loader sets are absent. */
export type StoredPhaseInstanceData = Omit<
  PhaseInstanceData,
  LoadedPhaseKey
> & {
  [Key in LoadedPhaseKey]?: never;
};

/** The phase without the keys only the loader sets, nor a new phase's rubric, so it can be stored. */
export const toStoredPhase = <
  T extends {
    formSchemas?: unknown;
    unlistedProposalFormSchemaIds?: unknown;
    reviewFormSchema?: unknown;
  },
>({
  formSchemas: _formSchemas,
  unlistedProposalFormSchemaIds: _unlistedProposalFormSchemaIds,
  reviewFormSchema: _reviewFormSchema,
  ...phase
}: T): Omit<T, LoadedPhaseKey | 'reviewFormSchema'> => phase;

export type PhaseSettingsSchema = JSONSchema7 & { ui?: UiSchema };

export const assertSettingsMatchSchema = ({
  settings,
  settingsSchema,
  phaseLabel,
}: {
  settings: Record<string, unknown>;
  settingsSchema: PhaseSettingsSchema;
  phaseLabel: string;
}): void => {
  // Ajv's strict mode rejects the `ui` key.
  const { ui: _ui, ...schema } = settingsSchema;
  const result = schemaValidator.validate(schema, settings);
  if (!result.valid) {
    throw new ValidationError(
      `Invalid settings for phase "${phaseLabel}"`,
      result.errors,
    );
  }
};

export interface PhaseInstanceData {
  phaseId: string;
  name?: string;
  description?: string;
  headline?: string;
  additionalInfo?: string;
  rules?: PhaseRules;
  selectionPipeline?: SelectionPipeline;
  settingsSchema?: PhaseSettingsSchema;
  startDate?: string;
  endDate?: string;
  settings?: Record<string, unknown>;
  /**
   * The forms new data can be created under in this phase, from the link
   * table. The phase loader sets it; it is never stored in phase data. Read
   * it through `getPhaseFormSchema` and `getPhaseFormSchemaId`.
   */
  formSchemas?: PhaseFormSchemaLink[];
  /**
   * Proposal forms the phase points at that `formSchemas` cannot hold: a blob
   * phase's pointer, or a linked form that does not parse. Never stored. Read
   * it only through `getPhaseFormSchemaId`, so the resolver still loads them.
   */
  unlistedProposalFormSchemaIds?: string[];
  /**
   * Develop prefill mappings (ADR 0022); read only through
   * `getDevelopPrefillMappings`. Set by a setup script, not the API.
   */
  developPrefillMappings?: SchemaMapping[];
  inviteOnly?: boolean;
}

/** Public-facing overview content (headline, short description, rich text body) */
export interface InstanceOverview {
  headline?: string;
  description?: string;
  /**
   * Rich text body. New content is a TipTap JSON doc (`editor.getJSON()`),
   * which the static renderer consumes directly. Legacy rows hold an HTML
   * string (`editor.getHTML()`) until backfilled; both shapes are read.
   */
  body?: string | JSONContent;
  /**
   * Storage object path (bucket-relative) of the hero background image,
   * resolved to a URL via `getPublicUrl`. Empty/undefined falls back to the
   * gradient banner. Admins upload it from the Process Builder Overview tab.
   */
  heroImage?: string;
}

/**
 * Overview patch accepted by `updateDecisionInstance`. Same headline rule as
 * `PhaseOverride`: `null` clears it, `undefined` leaves it unchanged, and `''`
 * never reaches here.
 */
export interface InstanceOverviewUpdate extends Omit<
  InstanceOverview,
  'headline'
> {
  headline?: string | null;
}

/** Where the not-yet-built develop step shows in the timeline: in front of `beforePhaseId`. */
export const developPlaceholderSchema = z.object({
  beforePhaseId: z.string().min(1),
});

export type DevelopPlaceholder = z.infer<typeof developPlaceholderSchema>;

/**
 * Instance data stored in processInstances table for new DecisionSchemaDefinition-based instances.
 * This structure must match instanceDataWithSchemaEncoder in the API encoders.
 */
export interface DecisionInstanceData {
  config?: ProcessConfig;
  overview?: InstanceOverview;
  fieldValues?: Record<string, unknown>;
  templateId?: string;
  templateVersion?: string;
  templateName?: string;
  templateDescription?: string;
  phases: PhaseInstanceData[];
  /** Proposal template (JSON Schema) */
  proposalTemplate?: FormJsonSchema;
  /** Rubric template (JSON Schema defining evaluation criteria) */
  rubricTemplate?: FormJsonSchema;
  developPlaceholder?: DevelopPlaceholder;
}

/** A phase about to be created. Its `reviewFormSchema` becomes a review form row and is never stored. */
export type NewPhaseInstanceData = StoredPhaseInstanceData & {
  reviewFormSchema?: FormJsonSchema;
};

/** Instance data about to be created, with the rubrics of its new phases. */
export type NewDecisionInstanceData = Omit<DecisionInstanceData, 'phases'> & {
  phases: NewPhaseInstanceData[];
};

export interface PhaseOverride {
  phaseId: string;
  name?: string;
  description?: string;
  /**
   * Phase headline override. `null` clears it (the phase page falls back to its
   * default copy), `undefined` leaves it unchanged. `''` is rejected at the API
   * boundary — an empty title is not valid content.
   */
  headline?: string | null;
  additionalInfo?: string;
  rules?: PhaseRules;
  startDate?: string;
  endDate?: string;
  settings?: Record<string, unknown>;
}

/**
 * Creates instance data from a DecisionSchemaDefinition template.
 * This generates the instanceData object that will be stored in the processInstances table.
 */
export function createInstanceDataFromTemplate(input: {
  template: DecisionSchemaDefinition;
  phaseOverrides?: PhaseOverride[];
}): NewDecisionInstanceData {
  const { template, phaseOverrides } = input;

  const firstPhase = template.phases[0];
  if (!firstPhase) {
    throw new CommonError('Template must have at least one phase');
  }

  // Create a map of phase overrides for quick lookup
  const overrideMap = new Map(
    phaseOverrides?.map((override) => [override.phaseId, override]) ?? [],
  );

  return {
    config: template.config,
    templateId: template.id,
    templateVersion: template.version,
    templateName: template.name,
    templateDescription: template.description,
    proposalTemplate: template.proposalTemplate,
    rubricTemplate: template.rubricTemplate,
    phases: template.phases.map((phase) => {
      const override = overrideMap.get(phase.id);

      if (override?.settings && phase.settings) {
        assertSettingsMatchSchema({
          settings: override.settings,
          settingsSchema: phase.settings,
          phaseLabel: phase.id,
        });
      }

      return {
        phaseId: phase.id,
        name: phase.name,
        headline: phase.name,
        ...(phase.description && { description: phase.description }),
        rules: phase.rules,
        ...(phase.selectionPipeline && {
          selectionPipeline: phase.selectionPipeline,
        }),
        ...(phase.settings && { settingsSchema: phase.settings }),
        ...(phase.rubricTemplate && { reviewFormSchema: phase.rubricTemplate }),
        ...(override?.startDate && {
          startDate: override.startDate,
        }),
        ...(override?.endDate && {
          endDate: override.endDate,
        }),
        ...(override?.settings && {
          settings: override.settings,
        }),
        ...(override?.headline && { headline: override.headline }),
      };
    }),
  };
}
