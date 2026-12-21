import {
  type FragmentCopy,
  type FragmentTextWrite,
  encodeFragments,
  getCollabClient,
  getOwnedDocumentNames,
  getTipTapClient,
} from '@op/collab';
import { db } from '@op/db/client';
import { ProposalReviewState } from '@op/db/schema';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';

import type { SchemaMapping } from '../../schemaMapping';
import { NotFoundError, ValidationError } from '../../utils';
import {
  type DevelopPrefillInput,
  type DevelopPrefillInstance,
  buildDevelopPrefill,
} from './getDevelopPrefill';
import { getDevelopPrefillMappings } from './getDevelopPrefillMappings';
import {
  PROPOSAL_TITLE_MAX_LENGTH,
  type ProposalDataInput,
  normalizeBudget,
  normalizeLocation,
  normalizeProposalCategories,
  parseProposalData,
} from './proposalDataSchema';
import type { PhaseInstanceData } from './schemas/instanceData';
import { getPreviousPhases } from './utils/phaseOrder';

/** What a new developed proposal starts with, from its sources. */
export type DevelopedEntryPrefill = {
  /** The mapped system fields: title, category, budget and location. */
  proposalData: ProposalDataInput;
  documentUpdate: Uint8Array<ArrayBuffer> | null;
};

/**
 * Maps the sources with the develop phase's prefill mappings. Best effort: a
 * failure is logged and gives null, and the entry is created without it.
 */
export async function getDevelopedEntryPrefill({
  instance,
  phases,
  developPhase,
  sourceProposalIds,
  user,
}: {
  instance: DevelopPrefillInstance;
  /** The instance's resolved phases (`getPhases`). */
  phases: PhaseInstanceData[];
  developPhase: PhaseInstanceData;
  sourceProposalIds: string[];
  user: User;
}): Promise<DevelopedEntryPrefill | null> {
  const mappings = getDevelopPrefillMappings(developPhase);
  // The develop screen offers the phase before the develop phase as sources.
  const sourcePhaseId = getPreviousPhases({ phases }, developPhase.phaseId).at(
    -1,
  )?.phaseId;
  if (mappings.length === 0 || !sourcePhaseId) {
    return null;
  }

  const context = {
    processInstanceId: instance.id,
    phaseId: developPhase.phaseId,
  };

  let data: Record<string, unknown>;
  let reviewPhaseIds: string[] = [];
  try {
    const reviews = await getSubmittedReviewInputs({
      instanceId: instance.id,
      mappings,
      sourceProposalIds,
    });
    ({ data } = await buildDevelopPrefill({
      instance,
      phases,
      targetPhase: developPhase,
      inputs: [
        ...sourceProposalIds.map((id): DevelopPrefillInput => ({
          type: 'proposal',
          phaseId: sourcePhaseId,
          id,
        })),
        ...reviews.inputs,
      ],
      mappings,
      user,
    }));
    reviewPhaseIds = reviews.phaseIds;
  } catch (error) {
    // A refused mapping or source is a config error that fails every create.
    if (error instanceof ValidationError || error instanceof NotFoundError) {
      logger.error('Develop prefill refused; creating the entry without it', {
        ...context,
        error,
      });
    } else {
      logger.warn('Develop prefill failed; creating the entry without it', {
        ...context,
        error,
      });
    }
    return null;
  }

  const unfilledFields = getUnfilledFields({
    mappings,
    data,
    sourcePhaseId,
    developPhaseId: developPhase.phaseId,
    sourceCount: sourceProposalIds.length,
    reviewPhaseIds,
  });
  if (unfilledFields) {
    logger.warn('Develop prefill left mapped fields empty', {
      ...context,
      unfilledFields,
      sourceProposalIds: sourceProposalIds.join(','),
    });
  }

  const proposalData = toSystemFields(data);

  let documentUpdate: Uint8Array<ArrayBuffer> | null = null;
  try {
    documentUpdate = await getEntryDocumentUpdate({
      fields: getFragmentRules({
        mappings,
        sourcePhaseId,
        developPhaseId: developPhase.phaseId,
        targetKeys: Object.keys(data),
      }),
      texts: getFragmentTexts(data),
      sourceProposalIds,
    });
  } catch (error) {
    logger.warn('Could not build the entry document from the develop sources', {
      ...context,
      error,
    });
  }

  return { proposalData, documentUpdate };
}

function getUnfilledFields({
  mappings,
  data,
  sourcePhaseId,
  developPhaseId,
  sourceCount,
  reviewPhaseIds,
}: {
  mappings: SchemaMapping[];
  data: Record<string, unknown>;
  sourcePhaseId: string;
  developPhaseId: string;
  sourceCount: number;
  reviewPhaseIds: string[];
}): string {
  const targets = new Set(
    mappings.flatMap((mapping) => mapping.fields.map(({ to }) => to)),
  );
  const applicableRules = mappings
    .filter(
      (mapping) =>
        mapping.to.type === 'proposal' &&
        mapping.to.phaseId === developPhaseId &&
        (mapping.from.type !== 'proposal' ||
          mapping.from.phaseId === sourcePhaseId),
    )
    .flatMap((mapping) => {
      // As in `buildDevelopPrefill`: several inputs drop the expression rules.
      const isDropped =
        sourceCount > 1 ||
        (mapping.from.type === 'review' &&
          reviewPhaseIds.filter((id) => id === mapping.from.phaseId).length >
            1);
      return mapping.fields.map((field) => ({
        to: field.to,
        isDropped: isDropped && typeof field.from !== 'string',
      }));
    });

  return [...targets]
    .filter((field) => {
      const value = data[field];
      return (
        !Object.hasOwn(data, field) ||
        (Array.isArray(value) && value.length === 0)
      );
    })
    .map((field) => {
      const rules = applicableRules.filter(({ to }) => to === field);
      if (rules.length === 0) {
        return `${field}:wrong_phase`;
      }
      if (rules.every(({ isDropped }) => isDropped)) {
        return `${field}:rule_dropped`;
      }
      return `${field}:no_value`;
    })
    .sort()
    .join(',');
}

async function getSubmittedReviewInputs({
  instanceId,
  mappings,
  sourceProposalIds,
}: {
  instanceId: string;
  mappings: SchemaMapping[];
  sourceProposalIds: string[];
}): Promise<{ inputs: DevelopPrefillInput[]; phaseIds: string[] }> {
  if (!mappings.some((mapping) => mapping.from.type === 'review')) {
    return { inputs: [], phaseIds: [] };
  }

  const reviews = await db.query.proposalReviews.findMany({
    where: {
      state: ProposalReviewState.SUBMITTED,
      assignment: {
        processInstanceId: instanceId,
        proposalId: { in: sourceProposalIds },
      },
    },
    columns: { id: true },
    with: { assignment: { columns: { phaseId: true } } },
  });

  return {
    inputs: reviews.map((review) => ({ type: 'review', id: review.id })),
    phaseIds: reviews.map((review) => review.assignment.phaseId),
  };
}

/**
 * The system fields the editor's autosave stores, through its normalizers.
 * The title is cut only at the hard limit, as it becomes the proposal's name.
 */
function toSystemFields(data: Record<string, unknown>): ProposalDataInput {
  const title =
    typeof data.title === 'string'
      ? data.title
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, PROPOSAL_TITLE_MAX_LENGTH)
          .trim()
      : '';
  const category = normalizeProposalCategories(data.category);
  const budget = normalizeBudget(data.budget);
  const location = normalizeLocation(data.location);

  return {
    ...(title ? { title } : {}),
    ...(category.length > 0 ? { category } : {}),
    ...(budget ? { budget } : {}),
    ...(location ? { location } : {}),
  };
}

/**
 * A rule with a nested source path or an expression has no fragment to copy.
 * `budget` is written as text instead, so it carries the target's currency.
 */
function getFragmentRules({
  mappings,
  sourcePhaseId,
  developPhaseId,
  targetKeys,
}: {
  mappings: SchemaMapping[];
  sourcePhaseId: string;
  developPhaseId: string;
  targetKeys: string[];
}): Array<{ from: string; to: string }> {
  const keys = new Set(targetKeys);

  return mappings
    .filter(
      (mapping) =>
        mapping.from.type === 'proposal' &&
        mapping.from.phaseId === sourcePhaseId &&
        mapping.to.type === 'proposal' &&
        mapping.to.phaseId === developPhaseId,
    )
    .flatMap((mapping) => mapping.fields)
    .flatMap(({ from, to }) =>
      typeof from === 'string' &&
      keys.has(to) &&
      !from.includes('.') &&
      to !== 'budget'
        ? [{ from, to }]
        : [],
    );
}

/**
 * A string can be rich text, which one paragraph would misrepresent, so only
 * the other values are written, as the JSON the field components store.
 */
function getFragmentTexts(data: Record<string, unknown>): FragmentTextWrite[] {
  return Object.entries(data).flatMap(([to, value]) =>
    value == null || typeof value === 'string'
      ? []
      : [{ to, text: JSON.stringify(value) }],
  );
}

/** A target that a fragment rule copies keeps the copy over its written text. */
async function getEntryDocumentUpdate({
  fields,
  texts,
  sourceProposalIds,
}: {
  fields: Array<{ from: string; to: string }>;
  texts: FragmentTextWrite[];
  sourceProposalIds: string[];
}): Promise<Uint8Array<ArrayBuffer> | null> {
  const copies = await getFragmentCopies({ fields, sourceProposalIds });
  return encodeFragments({ copies, texts });
}

/**
 * Each source document is fetched once. The mapped data holds a key only when
 * the sources agreed, so the first source that has the fragment fills it.
 */
async function getFragmentCopies({
  fields,
  sourceProposalIds,
}: {
  fields: Array<{ from: string; to: string }>;
  sourceProposalIds: string[];
}): Promise<FragmentCopy[]> {
  if (fields.length === 0) {
    return [];
  }

  const rows = await db.query.proposals.findMany({
    where: { id: { in: sourceProposalIds } },
    columns: { id: true, proposalData: true },
  });
  const proposalDataById = new Map(
    rows.map((row) => [row.id, parseProposalData(row.proposalData)]),
  );

  const sourceDocumentNames = [...proposalDataById.values()].flatMap(
    ({ collaborationDocId }) =>
      collaborationDocId ? [collaborationDocId] : [],
  );
  const ownedDocumentNames = await getOwnedDocumentNames(sourceDocumentNames);
  const client = getCollabClient();
  // Only a source without a row is read from TipTap Cloud, so its
  // credentials are needed only then.
  const tipTapClient = sourceDocumentNames.every((name) =>
    ownedDocumentNames.has(name),
  )
    ? null
    : getTipTapClient();
  const sourceUpdates = await Promise.all(
    sourceProposalIds.map(async (id) => {
      const proposalData = proposalDataById.get(id);
      if (!proposalData?.collaborationDocId) {
        return null;
      }
      const { collaborationDocId, collaborationDocVersionId } = proposalData;
      // As in `buildDevelopPrefill`, one unreadable source leaves the rest.
      try {
        if (tipTapClient && !ownedDocumentNames.has(collaborationDocId)) {
          return await tipTapClient.getDocumentUpdate(collaborationDocId, {
            version:
              typeof collaborationDocVersionId === 'number'
                ? collaborationDocVersionId
                : undefined,
          });
        }
        // A number on our document is a TipTap version from before the
        // document moved to us: read the live document.
        return await client.getDocumentUpdate(collaborationDocId, {
          ...(typeof collaborationDocVersionId === 'string' && {
            versionId: collaborationDocVersionId,
          }),
        });
      } catch (error) {
        logger.warn('Develop prefill skipped an unreadable source document', {
          proposalId: id,
          error,
        });
        return null;
      }
    }),
  );

  return fields.flatMap(({ from, to }) =>
    sourceUpdates.flatMap((sourceUpdate) =>
      sourceUpdate ? [{ sourceUpdate, from, to }] : [],
    ),
  );
}
