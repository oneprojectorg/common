import {
  type DbClient,
  type TransactionType,
  asc,
  db,
  eq,
  inArray,
} from '@op/db/client';
import {
  EntityType,
  type ProcessPhase,
  ProcessStatus,
  type Profile,
  processPhases,
  profiles,
} from '@op/db/schema';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { schemaRefSchema } from '../../schemaMapping/schema';
import { CommonError, NotFoundError, ValidationError } from '../../utils';
import { assertProfileAccess } from '../assert';
import { insertPhaseFormSchemaLink } from './phaseFormSchemas';
import { isFormJsonSchema } from './readFormJsonSchema';
import { schemaValidator } from './schemaValidator';
import {
  type PhaseInstanceData,
  type PhaseSettingsSchema,
  assertSettingsMatchSchema,
} from './schemas/instanceData';
import type { PhaseFormSchemaLink } from './schemas/phaseFormSchemas';
import {
  PHASE_NAME_TOO_LONG,
  phaseNameLengthSchema,
} from './schemas/phaseName';
import type { FormJsonSchema } from './types';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';
import {
  CURRENT_PHASE_MISSING,
  CURRENT_PHASE_UNDELETABLE,
  MAX_PHASES_PER_DECISION,
  STARTED_PHASES_LOCKED,
  getStartedPhasesChange,
} from './utils/phaseOrder';

// phaseId and name live on the phase's profile, formSchemas in the link table.
export type PhaseData = Omit<
  PhaseInstanceData,
  'phaseId' | 'name' | 'formSchemas'
>;

// TODO: drop phaseId from row data once every reference uses the row id.
type PhaseRowData = PhaseData & { phaseId?: string };

type InstanceDataPhase = Pick<PhaseInstanceData, 'phaseId' | 'name'>;

export interface ProcessPhaseWithProfile {
  id: string;
  profileId: string;
  sortOrder: number;
  data: PhaseRowData;
  formSchemas: PhaseFormSchemaLink[];
  unlistedProposalFormSchemaIds?: string[];
  name: string;
  slug: string;
}

const SLUG_ATTEMPTS = 3;

export const listPhasesByInstance = async ({
  db,
  processInstanceIds,
}: {
  db: DbClient;
  processInstanceIds: string[];
}): Promise<Map<string, PhaseInstanceData[]>> => {
  const rowsByInstance = await listPhaseRowsByInstance({
    db,
    processInstanceIds,
  });

  return new Map(
    [...rowsByInstance].map(([processInstanceId, rows]) => [
      processInstanceId,
      rows.map(toInstanceDataPhase),
    ]),
  );
};

export const listPhases = async ({
  db,
  processInstanceId,
}: {
  db: DbClient;
  processInstanceId: string;
}): Promise<ProcessPhaseWithProfile[]> =>
  (
    await listPhaseRowsByInstance({
      db,
      processInstanceIds: [processInstanceId],
    })
  ).get(processInstanceId) ?? [];

// Checked on the rows a write leaves, so every writer refuses the same states.
export const assertPhaseRowInvariants = ({
  rows,
  previousPhaseIds,
  instance,
}: {
  rows: ProcessPhaseWithProfile[];
  previousPhaseIds: readonly string[];
  instance: { status: string | null; currentStateId: string | null };
}): void => {
  // With no rows, readers fall back to instanceData.phases and resurrect them.
  if (rows.length === 0) {
    throw new ValidationError('A decision must keep at least one phase', {
      phases: 'Keep at least one phase',
    });
  }
  assertPhaseCountFits(rows.length);

  const { status, currentStateId } = instance;
  if (
    status !== ProcessStatus.DRAFT &&
    currentStateId !== null &&
    previousPhaseIds.includes(currentStateId) &&
    !rows.some((row) => phaseIdOf(row) === currentStateId)
  ) {
    throw new ValidationError(CURRENT_PHASE_UNDELETABLE, {
      phases: 'Move the decision to another phase first',
    });
  }
};

/**
 * On a decision past draft, refuses a write that adds, removes or reorders a
 * phase at or before the current one. Transitions unlink a deleted phase
 * without an error, so a changed history would go unnoticed.
 */
export const assertStartedPhasesKept = ({
  before,
  after,
  currentStateId,
}: {
  before: readonly string[];
  after: readonly string[];
  currentStateId: string | null;
}): void => {
  const change = getStartedPhasesChange({
    before,
    after,
    currentPhaseId: currentStateId,
  });
  if (change === 'currentPhaseMissing') {
    throw new ValidationError(CURRENT_PHASE_MISSING, {
      phases: 'Move the decision to an existing phase first',
    });
  }
  if (change === 'changed') {
    throw new ValidationError(STARTED_PHASES_LOCKED, {
      phases: 'Change only the phases after the current phase',
    });
  }
};

export const assertPhaseRowDates = ({
  rows,
  previousRows,
}: {
  rows: ProcessPhaseWithProfile[];
  previousRows: ProcessPhaseWithProfile[];
}): void => {
  const previousById = new Map(previousRows.map((row) => [row.id, row]));
  for (const row of rows) {
    if (
      hasPhaseDatesChanged({
        stored: previousById.get(row.id)?.data,
        merged: row.data,
      })
    ) {
      assertPhaseEndsOnOrAfterStart({ data: row.data, phaseLabel: row.name });
    }
  }
};

export const toInstanceDataPhase = (
  phase: ProcessPhaseWithProfile,
): PhaseInstanceData => ({
  ...phase.data,
  phaseId: phaseIdOf(phase),
  name: phase.name,
  formSchemas: phase.formSchemas,
  ...(phase.unlistedProposalFormSchemaIds && {
    unlistedProposalFormSchemaIds: phase.unlistedProposalFormSchemaIds,
  }),
});

// TODO: drop once transitions are keyed on phase rows alone.
export const resolveTransitionPhaseRowIds = <
  T extends { fromStateId: string | null; toStateId: string },
>({
  phases,
  transitions,
}: {
  phases: ProcessPhaseWithProfile[];
  transitions: T[];
}): (T & { fromPhaseId: string | null; toPhaseId: string | null })[] => {
  const rowIdByPhaseId = new Map(
    phases.map((phase) => [phaseIdOf(phase), phase.id]),
  );

  return transitions.map((transition) => ({
    ...transition,
    fromPhaseId:
      transition.fromStateId === null
        ? null
        : (rowIdByPhaseId.get(transition.fromStateId) ?? null),
    toPhaseId: rowIdByPhaseId.get(transition.toStateId) ?? null,
  }));
};

export const assertPhaseSchemasCompile = ({
  reviewFormSchema,
  proposalFormSchema,
  settingsSchema,
}: Pick<PhaseData, 'settingsSchema'> & {
  reviewFormSchema?: FormJsonSchema;
  proposalFormSchema?: FormJsonSchema;
}): void => {
  if (reviewFormSchema) {
    schemaValidator.validateJsonSchema(reviewFormSchema);
  }
  if (proposalFormSchema) {
    schemaValidator.validateJsonSchema(proposalFormSchema);
  }
  if (settingsSchema) {
    const { ui: _ui, ...schema } = settingsSchema;
    schemaValidator.validateJsonSchema(schema);
  }
};

type PhaseSettingsFields = Pick<PhaseData, 'settings' | 'settingsSchema'>;

export const assertPhaseSettings = ({
  data,
  phaseLabel,
}: {
  data: PhaseSettingsFields;
  phaseLabel: string;
}): void => {
  if (!data.settings) {
    return;
  }
  if (!data.settingsSchema) {
    throw new ValidationError('Phase settings need a settings schema', {
      settingsSchema: 'Required when settings are given',
    });
  }
  assertSettingsMatchSchema({
    settings: data.settings,
    settingsSchema: data.settingsSchema,
    phaseLabel,
  });
};

export const readPhaseSettings = (data: unknown): PhaseSettingsFields => {
  if (!isJsonObject(data)) {
    return {};
  }
  return {
    ...(isJsonObject(data.settings) && { settings: data.settings }),
    ...(isSettingsSchema(data.settingsSchema) && {
      settingsSchema: data.settingsSchema,
    }),
  };
};

export const assertPhaseEndsOnOrAfterStart = ({
  data,
  phaseLabel,
}: {
  data: unknown;
  phaseLabel: string;
}): void => {
  if (
    !isJsonObject(data) ||
    typeof data.startDate !== 'string' ||
    typeof data.endDate !== 'string'
  ) {
    return;
  }
  if (Date.parse(data.endDate) < Date.parse(data.startDate)) {
    throw new ValidationError(
      `Phase "${phaseLabel}" cannot end before it starts`,
      { endDate: 'End the phase on or after its start date' },
    );
  }
};

const hasPhaseDatesChanged = ({
  stored,
  merged,
}: {
  stored: unknown;
  merged: unknown;
}): boolean => {
  const before = isJsonObject(stored) ? stored : {};
  const after = isJsonObject(merged) ? merged : {};
  return (
    !isSameInstant(before.startDate, after.startDate) ||
    !isSameInstant(before.endDate, after.endDate)
  );
};

const isSameInstant = (a: unknown, b: unknown): boolean => {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return a === b;
  }
  const parsedA = Date.parse(a);
  const parsedB = Date.parse(b);
  if (Number.isNaN(parsedA) || Number.isNaN(parsedB)) {
    return a === b;
  }
  return parsedA === parsedB;
};

export const getPhaseAsDecisionAdmin = async ({
  user,
  phaseId,
}: {
  user: User;
  phaseId: string;
}): Promise<{
  profileId: string;
  processInstanceId: string;
  decisionProfileId: string;
  isDraft: boolean;
  data: PhaseRowData;
}> => {
  const phase = await db.query.processPhases.findFirst({
    where: { id: phaseId },
    columns: { profileId: true, processInstanceId: true, data: true },
    with: { processInstance: { columns: { profileId: true, status: true } } },
  });

  if (!phase) {
    throw new NotFoundError('Phase', phaseId);
  }

  const decisionProfileId = await assertDecisionAdmin({
    user,
    decisionProfileId: phase.processInstance.profileId,
  });

  return {
    profileId: phase.profileId,
    processInstanceId: phase.processInstanceId,
    decisionProfileId,
    isDraft: phase.processInstance.status === ProcessStatus.DRAFT,
    data: toPhaseRowData(phase.data),
  };
};

export const assertDecisionAdmin = async ({
  user,
  decisionProfileId,
}: {
  user: User;
  decisionProfileId: string | null;
}): Promise<string> => {
  // Legacy instances can lack a profile.
  if (!decisionProfileId) {
    throw new CommonError('Decision profile not found');
  }

  await assertProfileAccess({
    user,
    profileId: decisionProfileId,
    permissions: { decisions: permission.ADMIN },
  });

  return decisionProfileId;
};

// Callers authorize first. Settings are unchecked: legacy instance data can
// hold settings without a schema, and conversion copies it.
export const insertPhase = async ({
  tx,
  processInstanceId,
  name,
  sortOrder,
  data,
  formSchemas = [],
  unlistedProposalFormSchemaIds,
  generateSlug = generatePhaseSlug,
}: {
  tx: TransactionType;
  processInstanceId: string;
  name: string;
  sortOrder: number;
  data?: PhaseRowData;
  // The forms the new phase is created with; each gets a link row.
  formSchemas?: PhaseFormSchemaLink[];
  // Each also gets a proposal link row; a blob phase's pointer converts this way.
  unlistedProposalFormSchemaIds?: string[];
  // Only tests pass this, to force slug clashes.
  generateSlug?: () => string;
}): Promise<{
  phase: ProcessPhase;
  profile: Profile;
  formSchemas: PhaseFormSchemaLink[];
}> => {
  const profile = await insertPhaseProfile({ tx, name, generateSlug });

  const [phase] = await tx
    .insert(processPhases)
    .values({
      processInstanceId,
      sortOrder,
      profileId: profile.id,
      data: data ?? {},
    })
    .returning();

  if (!phase) {
    throw new CommonError('Failed to create phase');
  }

  const links: Pick<PhaseFormSchemaLink, 'formSchemaId' | 'type'>[] = [
    ...formSchemas,
    ...(unlistedProposalFormSchemaIds ?? []).map(
      (formSchemaId): Pick<PhaseFormSchemaLink, 'formSchemaId' | 'type'> => ({
        formSchemaId,
        type: 'proposal',
      }),
    ),
  ];
  for (const { formSchemaId, type } of links) {
    await insertPhaseFormSchemaLink({
      tx,
      processPhaseId: phase.id,
      formSchemaId,
      type,
    });
  }

  return { phase, profile, formSchemas };
};

// Upserts rows keyed on phaseId; a phase left out is deleted with its profile.
export const reconcilePhases = async ({
  tx,
  processInstanceId,
  existing,
  phases,
}: {
  tx: TransactionType;
  processInstanceId: string;
  existing: ProcessPhaseWithProfile[];
  // `reviewFormSchema` is a key older blob phases can still hold.
  phases: readonly (PhaseInstanceData & { reviewFormSchema?: unknown })[];
}): Promise<ProcessPhaseWithProfile[]> => {
  assertPhaseCountFits(phases.length);
  assertPhasesCanBeMinted(phases);
  assertPhaseNamesFit(phases);

  const existingByPhaseId = new Map(
    existing.map((phase) => [phaseIdOf(phase), phase]),
  );
  const rows: ProcessPhaseWithProfile[] = [];

  for (const [sortOrder, phase] of phases.entries()) {
    const current = existingByPhaseId.get(phase.phaseId);
    // A phase's forms come from its links; the row never stores them.
    const {
      name: _name,
      formSchemas,
      unlistedProposalFormSchemaIds,
      reviewFormSchema: _reviewFormSchema,
      ...data
    } = phase;
    const name = getPhaseProfileName(phase);

    if (!current) {
      const inserted = await insertPhase({
        tx,
        processInstanceId,
        name,
        sortOrder,
        data,
        formSchemas,
        unlistedProposalFormSchemaIds,
      });
      rows.push({
        id: inserted.phase.id,
        profileId: inserted.profile.id,
        sortOrder,
        data,
        formSchemas: inserted.formSchemas,
        ...(unlistedProposalFormSchemaIds && { unlistedProposalFormSchemaIds }),
        name: inserted.profile.name,
        slug: inserted.profile.slug,
      });
      continue;
    }
    rows.push({ ...current, sortOrder, data, name });

    if (
      current.sortOrder !== sortOrder ||
      !isDeepStrictEqual(current.data, data)
    ) {
      await tx
        .update(processPhases)
        .set({ sortOrder, data })
        .where(eq(processPhases.id, current.id));
    }

    if (current.name !== name) {
      await tx
        .update(profiles)
        .set({ name })
        .where(eq(profiles.id, current.profileId));
    }
  }

  const listed = new Set(phases.map(({ phaseId }) => phaseId));
  const removed = existing
    .filter((phase) => !listed.has(phaseIdOf(phase)))
    .map((phase) => phase.profileId);
  if (removed.length > 0) {
    // The profile cascades to the phase row.
    await tx.delete(profiles).where(inArray(profiles.id, removed));
  }

  return rows;
};

// TODO: remove once references store the row id instead of data.phaseId.
export const phaseIdOf = (phase: ProcessPhaseWithProfile): string =>
  phase.data.phaseId ?? phase.slug;

export const assertPhaseCountFits = (count: number): void => {
  if (count > MAX_PHASES_PER_DECISION) {
    throw new ValidationError(
      `A decision can have at most ${MAX_PHASES_PER_DECISION} phases`,
      { phases: `Remove ${count - MAX_PHASES_PER_DECISION}` },
    );
  }
};

// TODO: remove once rows stop carrying phaseId and nothing mints from instance_data.
export const assertPhasesCanBeMinted = (
  phases: readonly InstanceDataPhase[],
): void => {
  const phaseIds = new Set<string>();
  for (const phase of phases) {
    if (!phase.phaseId) {
      throw new ValidationError('There is a phase with no id', {
        phaseId: 'Required',
      });
    }
    if (phaseIds.has(phase.phaseId)) {
      throw new ValidationError(
        `There are two phases with the id "${phase.phaseId}"`,
        { phaseId: 'Must be unique' },
      );
    }
    phaseIds.add(phase.phaseId);
  }
};

export const assertPhaseNamesFit = (
  phases: readonly InstanceDataPhase[],
): void => {
  for (const phase of phases) {
    const name = getPhaseProfileName(phase);
    if (!phaseNameLengthSchema.safeParse(name).success) {
      throw new ValidationError(PHASE_NAME_TOO_LONG, {
        name: `Shorten "${name.slice(0, 24)}…"`,
      });
    }
  }
};

const getPhaseProfileName = ({ phaseId, name }: InstanceDataPhase): string =>
  name?.trim() || phaseId;

const insertPhaseProfile = async ({
  tx,
  name,
  generateSlug,
}: {
  tx: TransactionType;
  name: string;
  generateSlug: () => string;
}): Promise<Profile> => {
  for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt++) {
    const [profile] = await tx
      .insert(profiles)
      .values({
        type: EntityType.PHASE,
        name,
        slug: generateSlug(),
      })
      .onConflictDoNothing({ target: profiles.slug })
      .returning();

    if (profile) {
      return profile;
    }
  }

  throw new CommonError('Failed to create phase profile');
};

const generatePhaseSlug = () => randomUUID().slice(0, 8);

// Writers need the row and profile ids, so they read the rows unconverted.
const listPhaseRowsByInstance = async ({
  db,
  processInstanceIds,
}: {
  db: DbClient;
  processInstanceIds: string[];
}): Promise<Map<string, ProcessPhaseWithProfile[]>> => {
  const phasesByInstance = new Map<string, ProcessPhaseWithProfile[]>();

  if (processInstanceIds.length === 0) {
    return phasesByInstance;
  }

  const rows = await db
    .select({
      processInstanceId: processPhases.processInstanceId,
      id: processPhases.id,
      profileId: processPhases.profileId,
      sortOrder: processPhases.sortOrder,
      data: processPhases.data,
      name: profiles.name,
      slug: profiles.slug,
    })
    .from(processPhases)
    .innerJoin(profiles, eq(profiles.id, processPhases.profileId))
    .where(inArray(processPhases.processInstanceId, processInstanceIds))
    .orderBy(
      asc(processPhases.processInstanceId),
      asc(processPhases.sortOrder),
      asc(processPhases.createdAt),
      asc(processPhases.id),
    );

  const links =
    rows.length === 0
      ? []
      : await db.query.processPhaseFormSchemas.findMany({
          where: { processPhaseId: { in: rows.map(({ id }) => id) } },
          columns: { processPhaseId: true, formSchemaId: true, type: true },
        });
  const linksByPhase = new Map<string, typeof links>();
  for (const link of links) {
    linksByPhase.set(link.processPhaseId, [
      ...(linksByPhase.get(link.processPhaseId) ?? []),
      link,
    ]);
  }

  const formRows =
    links.length === 0
      ? []
      : await db.query.formSchemas.findMany({
          where: {
            id: {
              in: [...new Set(links.map(({ formSchemaId }) => formSchemaId))],
            },
          },
          columns: { id: true, schema: true },
        });
  const storedSchemasById = new Map(
    formRows.map(({ id, schema }) => [id, schema]),
  );

  for (const { processInstanceId, data, ...phase } of rows) {
    const phases = phasesByInstance.get(processInstanceId) ?? [];
    const formSchemas: PhaseFormSchemaLink[] = [];
    const unlistedProposalFormSchemaIds: string[] = [];
    for (const { formSchemaId, type } of linksByPhase.get(phase.id) ?? []) {
      const linkType = schemaRefSchema.shape.type.parse(type);
      const schema = getLinkedFormSchema({ storedSchemasById, formSchemaId });
      if (schema) {
        formSchemas.push({ type: linkType, formSchemaId, schema });
        continue;
      }
      if (linkType === 'review') {
        throw new ValidationError('Form schema is not a proposal template');
      }
      // Only a read of this proposal form fails on it, through the resolver.
      logger.error('Linked proposal form does not parse', {
        processPhaseId: phase.id,
        formSchemaId,
      });
      unlistedProposalFormSchemaIds.push(formSchemaId);
    }
    // Refuses a phase with two review links, as every review read would.
    getPhaseFormSchemaId({ phase: { formSchemas }, type: 'review' });
    phases.push({
      ...phase,
      data: withoutStoredRubric(toPhaseRowData(data)),
      formSchemas,
      ...(unlistedProposalFormSchemaIds.length > 0 && {
        unlistedProposalFormSchemaIds,
      }),
    });
    phasesByInstance.set(processInstanceId, phases);
  }

  return phasesByInstance;
};

// A rubric the row data still stores is ignored: only the review link gives one.
const withoutStoredRubric = ({
  rubricTemplate: _storedRubric,
  ...data
}: PhaseRowData & { rubricTemplate?: unknown }): PhaseRowData => data;

// The linked form, or null when its stored schema does not parse.
const getLinkedFormSchema = ({
  storedSchemasById,
  formSchemaId,
}: {
  storedSchemasById: ReadonlyMap<string, unknown>;
  formSchemaId: string;
}): FormJsonSchema | null => {
  if (!storedSchemasById.has(formSchemaId)) {
    throw new NotFoundError('Form schema', formSchemaId);
  }
  const schema = storedSchemasById.get(formSchemaId);
  return isFormJsonSchema(schema) ? schema : null;
};

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPhaseRowData = (value: unknown): value is PhaseRowData =>
  isJsonObject(value);

// No phase field is nullable, but older rows can hold null; read it as unset so one row cannot fail a whole response.
// `formSchemaId` is dropped: rows written before the link table hold it until a script removes it.
export const toPhaseRowData = (value: unknown): PhaseRowData => {
  if (!isJsonObject(value)) {
    return {};
  }
  const data = Object.fromEntries(
    Object.entries(value).filter(
      ([key, field]) => field !== null && key !== 'formSchemaId',
    ),
  );
  return isPhaseRowData(data) ? data : {};
};

// Shape only; Ajv compiles it when the settings are checked.
const isSettingsSchema = (value: unknown): value is PhaseSettingsSchema =>
  isJsonObject(value);
