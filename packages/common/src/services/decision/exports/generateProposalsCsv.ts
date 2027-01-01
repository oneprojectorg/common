import { stringify } from 'csv-stringify/sync';

import { ValidationError } from '../../../utils';
import type { ProposalDocumentContent } from '../getProposalDocumentsContent';
import {
  findSchemaOption,
  formatProposalCategories,
  getPlaceCoordinates,
  getSchemaFieldTitle,
  type LocationData,
  normalizeBudget,
  normalizeLocation,
  normalizeProposalCategories,
  type ProposalData,
  parseProposalData,
  schemaHasOptions,
} from '../proposalDataSchema';
import {
  collectProposalBodyDoc,
  resolveBudgetOverride,
  resolveDocumentFieldValues,
} from '../proposalListPreview';
import type { Proposal } from '../schemas/proposal';
import { tiptapDocToPlainText } from '../tiptapDocToPlainText';
import type { FormJsonSchema, XFormatPropertySchema } from '../types';
import {
  claimUniqueHeader,
  getProposalExportFields,
  getProposalExportFixedFields,
  getTemplateFieldKey,
  PROPOSAL_EXPORT_LINK_FIELDS,
  type ProposalExportField,
  type ProposalExportFixedFieldKey,
  type ProposalExportLinkFieldKey,
  toCustomFieldKey,
} from './getProposalExportFields';
import type {
  ReviewPhaseForExport,
  SubmittedReviewAnswers,
} from './listReviewAnswersForExport';

/**
 * The fields of a listed proposal that the export reads. `submittedBy` and
 * `documentContent` are narrowed by hand: the `listProposals` author carries a
 * storage row that `proposalSchema` does not accept unparsed, and the shared
 * fragment helpers need a `type` on every fragment, which the schema leaves optional.
 */
export type ProposalForExport = Pick<
  Proposal,
  | 'id'
  | 'processInstanceId'
  | 'formSchemaId'
  | 'proposalData'
  | 'status'
  | 'shortCode'
  | 'createdAt'
  | 'updatedAt'
  | 'profileId'
  | 'profile'
  | 'likesCount'
  | 'commentsCount'
  | 'followersCount'
  | 'formSchema'
> & {
  submittedBy?: Pick<
    NonNullable<Proposal['submittedBy']>,
    'name' | 'participantNumber'
  >;
  documentContent?: ProposalDocumentContent;
};

type ProposalExportSource = {
  proposal: ProposalForExport;
  reviews: SubmittedReviewAnswers[];
  hasSubmittedReview: boolean;
};

/** One exported proposal with the reviews and sources that belong to it. */
export interface ProposalExportRow {
  proposal: ProposalForExport;
  /** The proposal's own submitted reviews, in the requested phases. */
  reviews: SubmittedReviewAnswers[];
  hasSubmittedReview: boolean;
  /** The sources of a developed proposal, oldest edge first. */
  sources: ProposalExportSource[];
}

/**
 * Plain text of a proposal's body, for the Description column.
 *
 * Reads the same fragments the list preview and the proposal page render, via
 * the shared walk. It previously read only `fragments.default` — the legacy
 * single-fragment shape — so every proposal on a template exported an empty
 * description while legacy proposals kept working, which is why it went
 * unnoticed. Templated documents key their fragments by field name (`summary`
 * for the current templates).
 */
function getDocumentDescription(
  proposal: ProposalForExport,
  snapshot: ProposalData,
): string {
  const documentContent = proposal.documentContent;

  if (documentContent?.type === 'json') {
    const bodyDoc = collectProposalBodyDoc({
      fragments: documentContent.fragments,
      formSchema: proposal.formSchema ?? null,
    });

    if (!bodyDoc) {
      return '';
    }

    try {
      return tiptapDocToPlainText(bodyDoc).trim();
    } catch {
      // Malformed live doc — same "keep the snapshot" fallback the
      // budget/category/location overrides use below.
      return snapshot.description?.trim() || '';
    }
  }

  return snapshot.description?.trim() || '';
}

/** Template field keys whose live document value can override the snapshot below. */
const OVERRIDABLE_FIELD_KEYS = ['budget', 'category', 'location'] as const;

/**
 * Only a string or array resolution counts as "the document set a
 * category" — `assembleProposalData`'s generic JSON-parse fallback can
 * resolve a malformed fragment to a number/boolean/object, which
 * `normalizeProposalCategories` would otherwise silently collapse to `[]`,
 * indistinguishable from a deliberate "cleared every category" edit (a
 * genuine `[]` from a real string/array parse). Treating only the latter as
 * resolved keeps a malformed fragment from blanking `existing` while still
 * letting a real clear come through.
 */
function resolveCategoryOverride(raw: unknown, existing: string[]): string[] {
  const isResolved =
    typeof raw === 'string' ||
    (Array.isArray(raw) && raw.every((value) => typeof value === 'string'));

  return isResolved ? normalizeProposalCategories(raw) : existing;
}

/**
 * Coordinates from a resolved location are always trusted (a pin drop is
 * never stale the way an address lookup can be pending); a missing
 * `address`/`placeId` — an ungeocoded pin, plausible mid-edit before the
 * async reverse-geocode has resolved — falls back to `existing`'s label
 * field-by-field, since a stale label beats none until the resolve catches
 * up. `existing`'s `placeLat`/`placeLng` are never carried forward: those
 * pin the *old* geocoded point, and `getPlaceCoordinates` prefers them over
 * `lat`/`lng` — keeping them would have the new pin's own coordinates lose
 * to the stale ones they exist to override.
 */
function resolveLocationOverride(
  raw: unknown,
  existing: LocationData | null | undefined,
): LocationData | undefined {
  const resolved = normalizeLocation(raw);
  if (!resolved) {
    return existing ?? undefined;
  }

  return {
    ...resolved,
    address: resolved.address ?? existing?.address,
    placeId: resolved.placeId ?? existing?.placeId,
  };
}

/**
 * The proposal's snapshot data, with `budget`/`category`/`location`
 * overridden by the live document wherever it resolved successfully — the
 * authoritative values, since `proposalData` is a creation-time snapshot
 * that goes stale once a field is edited in the collab doc after submission.
 * A malformed or missing fragment keeps the snapshot value rather than
 * blanking a previously-valid column.
 */
function resolveProposalData(
  snapshot: ProposalData,
  overrides: Record<string, unknown>,
): ProposalData {
  return {
    ...snapshot,
    budget: resolveBudgetOverride(overrides.budget, snapshot.budget),
    category: resolveCategoryOverride(overrides.category, snapshot.category),
    location: resolveLocationOverride(overrides.location, snapshot.location),
  };
}

/** One CSV column for a template field, keyed by its template field key. */
interface CustomFieldColumn {
  key: string;
  header: string;
}

/**
 * A custom field's value as CSV text: strings/numbers resolve through the
 * field's schema options first (a `dropdown`/`radio` value is its raw
 * `const`, not its display title); money/location values render as
 * readable text; anything else falls back to a JSON dump.
 */
function formatCustomFieldValue(
  value: unknown,
  schema: XFormatPropertySchema | undefined,
): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }

  // `findSchemaOption` stringifies both sides, so it also matches a `radio`
  // scale's numeric-looking `const` (e.g. `"5"`), which resolves as a
  // number rather than a string.
  if (typeof value === 'string' || typeof value === 'number') {
    return findSchemaOption(schema, value)?.title ?? String(value);
  }

  if (Array.isArray(value)) {
    return value.every(
      (entry) => typeof entry === 'string' || typeof entry === 'number',
    )
      ? value
          .map(
            (entry) => findSchemaOption(schema, entry)?.title ?? String(entry),
          )
          .join(', ')
      : JSON.stringify(value);
  }

  if (typeof value === 'object') {
    // Only `money`/`location` fields resolve to an object here — dispatch
    // on the field's own `x-format` rather than guessing via both
    // normalizers, so a malformed value can't get misread as the other
    // shape.
    if (schema?.['x-format'] === 'money') {
      const budget = normalizeBudget(value);
      if (budget) {
        return `${budget.amount} ${budget.currency}`;
      }
    } else if (schema?.['x-format'] === 'location') {
      const location = normalizeLocation(value);
      if (location) {
        return location.address ?? `${location.lat}, ${location.lng}`;
      }
    }

    return JSON.stringify(value);
  }

  return String(value);
}

/**
 * Every custom column's value for one proposal, from the shared `overrides`
 * result (see `buildProposalRow`), falling back to the snapshot.
 */
function resolveCustomFieldValues(
  snapshot: ProposalData,
  formSchema: FormJsonSchema | null,
  overrides: Record<string, unknown>,
  columns: CustomFieldColumn[],
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const { key } of columns) {
    // `Object.hasOwn`, not `key in` — `in` also matches inherited
    // `Object.prototype` keys (`toString`, ...), which a field key could
    // collide with.
    const raw = Object.hasOwn(overrides, key) ? overrides[key] : snapshot[key];
    values[toCustomFieldKey(key)] = formatCustomFieldValue(
      raw,
      formSchema?.properties?.[key],
    );
  }
  return values;
}

// Flat one-column-per-field CSV row builder; the count is independent
// optional-chaining/fallback expressions, not branching logic, and splitting
// it further would only obscure the column list.
// fallow-ignore-next-line complexity
function buildProposalValues({
  proposal: p,
  customFieldColumns,
}: {
  proposal: ProposalForExport;
  customFieldColumns: CustomFieldColumn[];
}) {
  const snapshot = parseProposalData(p.proposalData);
  const documentContent = p.documentContent;
  const formSchema = p.formSchema ?? null;

  // One shared fragment walk for every overridable key, fixed and custom.
  const overrides =
    documentContent?.type === 'json'
      ? resolveDocumentFieldValues({
          fragments: documentContent.fragments,
          formSchema,
          keys: [
            ...OVERRIDABLE_FIELD_KEYS,
            ...customFieldColumns.map((column) => column.key),
          ],
        })
      : {};

  const proposalData = resolveProposalData(snapshot, overrides);

  // Geocoded place coordinates, so co-located ideas plot on one point rather
  // than scattering by however precisely each submitter dropped their pin.
  // `getPlaceCoordinates` falls back to the pin when the geocoder found no
  // match — emitting blanks there would silently drop those ideas off the
  // map, which is the opposite of what this export is for.
  const place = proposalData.location
    ? getPlaceCoordinates(proposalData.location)
    : undefined;

  const fixedValues = {
    proposalId: p.id,
    code: p.shortCode ?? '',
    title: p.profile?.name || '',
    description: getDocumentDescription(p, snapshot),
    budget: proposalData.budget?.amount ?? '',
    currency: proposalData.budget?.currency ?? '',
    categories: formatProposalCategories(proposalData.category),
    address: proposalData.location?.address ?? '',
    locationNote: proposalData.location?.note ?? '',
    latitude: place?.lat ?? '',
    longitude: place?.lng ?? '',
    status: p.status,
    submittedBy: p.submittedBy?.name || '',
    participantNumber: p.submittedBy?.participantNumber ?? '',
    profileId: p.profileId,
    likes: p.likesCount || 0,
    comments: p.commentsCount || 0,
    followers: p.followersCount || 0,
    createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : '',
    updatedAt: p.updatedAt ? new Date(p.updatedAt).toISOString() : '',
  } satisfies Record<ProposalExportFixedFieldKey, unknown>;

  return {
    ...fixedValues,
    ...resolveCustomFieldValues(
      snapshot,
      formSchema,
      overrides,
      customFieldColumns,
    ),
  };
}

function buildProposalRow({
  row,
  customFieldColumns,
  getProposalUrl,
  getProposalReviewsUrl,
}: {
  row: ProposalExportRow;
  customFieldColumns: CustomFieldColumn[];
  getProposalUrl: (proposalProfileId: string) => string;
  getProposalReviewsUrl: (proposalProfileId: string) => string;
}) {
  const { proposal: p, sources } = row;
  const linkValues = {
    proposalLink: getProposalUrl(p.profileId),
    contributingProposalLinks: sources
      .map((source) => getProposalUrl(source.proposal.profileId))
      .join(', '),
  } satisfies Record<ProposalExportLinkFieldKey, string>;
  return {
    ...buildProposalValues({ proposal: p, customFieldColumns }),
    ...linkValues,
    'Review Links': [
      { profileId: p.profileId, hasSubmittedReview: row.hasSubmittedReview },
      ...sources.map((source) => ({
        profileId: source.proposal.profileId,
        hasSubmittedReview: source.hasSubmittedReview,
      })),
    ]
      .filter((proposal) => proposal.hasSubmittedReview)
      .map((proposal) => getProposalReviewsUrl(proposal.profileId))
      .join(', '),
  };
}

/**
 * Every custom-field column across all proposals, deduped and ordered by
 * first appearance, with headers disambiguated against collisions (a custom
 * field's title colliding with a fixed column or another field's title).
 *
 * Cached by `processInstanceId`, not `formSchema` identity: this
 * export runs inside an Inngest step function, where the proposals list can
 * cross a checkpoint boundary that hands back a freshly-deserialized
 * template per row even when they all describe the same instance.
 */
function collectCustomFieldColumns({
  proposals,
  usedHeaders,
}: {
  proposals: ProposalForExport[];
  usedHeaders: Set<string>;
}): CustomFieldColumn[] {
  const columns = new Map<string, CustomFieldColumn>();
  const fieldsByTemplate = new Map<string, ProposalExportField[]>();

  for (const p of proposals) {
    if (!p.formSchema) {
      continue;
    }

    const templateKey = p.formSchemaId ?? p.processInstanceId;
    let templateFields = fieldsByTemplate.get(templateKey);
    if (!templateFields) {
      templateFields = getProposalExportFields(p.formSchema);
      fieldsByTemplate.set(templateKey, templateFields);
    }

    for (const field of templateFields) {
      const templateFieldKey = getTemplateFieldKey(field.key);
      if (templateFieldKey === undefined || columns.has(templateFieldKey)) {
        continue;
      }

      columns.set(templateFieldKey, {
        key: templateFieldKey,
        header: claimUniqueHeader({
          header: field.label,
          suffix: templateFieldKey,
          usedHeaders,
        }),
      });
    }
  }

  return [...columns.values()];
}

/** One CSV column for a rubric field of one phase. */
interface ReviewAnswerColumn {
  key: string;
  header: string;
  phaseId: string;
  fieldKey: string;
  fieldSchema: XFormatPropertySchema | undefined;
}

/**
 * One column per requested rubric field, in rubric field order, for each phase.
 * Unless `includePhasesWithoutReviews`, a phase without a submitted review
 * among the exported proposals gets no columns.
 */
function collectReviewAnswerColumns({
  rows,
  reviewPhases,
  includePhasesWithoutReviews,
  usedHeaders,
}: {
  rows: ProposalExportRow[];
  reviewPhases: ReviewPhaseForExport[];
  includePhasesWithoutReviews: boolean;
  usedHeaders: Set<string>;
}): ReviewAnswerColumn[] {
  const reviewedPhaseIds = new Set(
    rows.flatMap(getRowReviews).map((review) => review.phaseId),
  );

  return reviewPhases
    .filter(
      (phase) =>
        includePhasesWithoutReviews || reviewedPhaseIds.has(phase.phaseId),
    )
    .flatMap((phase) => {
      const properties = phase.reviewFormSchema.properties ?? {};
      return phase.fieldKeys.map((fieldKey) => ({
        phaseId: phase.phaseId,
        fieldKey,
        fieldSchema: properties[fieldKey],
        header: claimUniqueHeader({
          header: `${phase.name}: ${getSchemaFieldTitle(properties[fieldKey], fieldKey)}`,
          suffix: `${phase.phaseId}.${fieldKey}`,
          usedHeaders,
        }),
      }));
    })
    .map((column, index) => ({ ...column, key: `review:${index}` }));
}

/** A developed proposal's own reviews, then the reviews of each source in edge order. */
function getRowReviews(row: ProposalExportRow): SubmittedReviewAnswers[] {
  return [...row.reviews, ...row.sources.flatMap((source) => source.reviews)];
}

/**
 * Every review column's value for one proposal: the distinct answers of its
 * reviews in that phase, with multi-select answers flattened and option
 * values shown as their titles. A value whose shape the rubric does not
 * expect is written as raw text, like a malformed custom field.
 */
function resolveReviewAnswerValues({
  columns,
  reviews,
}: {
  columns: ReviewAnswerColumn[];
  reviews: SubmittedReviewAnswers[];
}): Record<string, string> {
  const values: Record<string, string> = {};
  for (const column of columns) {
    const texts = new Set(
      reviews.flatMap((review) => formatReviewAnswer({ column, review })),
    );
    // Answers picked from options are short; free answers can hold commas.
    values[column.key] = [...texts].join(
      schemaHasOptions(column.fieldSchema) ? ', ' : '\n',
    );
  }
  return values;
}

function formatReviewAnswer({
  column,
  review,
}: {
  column: ReviewAnswerColumn;
  review: SubmittedReviewAnswers;
}): string[] {
  if (
    review.phaseId !== column.phaseId ||
    !Object.hasOwn(review.answers, column.fieldKey)
  ) {
    return [];
  }
  const answer = review.answers[column.fieldKey];
  const entries: unknown[] = Array.isArray(answer) ? answer : [answer];
  return entries
    .map((entry) => formatCustomFieldValue(entry, column.fieldSchema))
    .filter((text) => text !== '');
}

const LINK_FIELD_LABELS = PROPOSAL_EXPORT_LINK_FIELDS.map(({ label }) => label);

const REVIEW_LINK_COLUMNS = ['Review Links'];

const REVIEW_RECORD_COLUMNS = [
  'Record',
  'Review Phase',
  'Reviewer',
  'Reviewer Participant Number',
  'Reviewed At',
];

const toFixedColumns = (headers: string[]) =>
  headers.map((header) => ({ key: header, header }));

function buildReviewRows<TRow extends object>({
  proposalRow,
  reviews,
  reviewPhases,
  reviewAnswerColumns,
}: {
  proposalRow: TRow;
  reviews: SubmittedReviewAnswers[];
  reviewPhases: ReviewPhaseForExport[];
  reviewAnswerColumns: ReviewAnswerColumn[];
}) {
  if (reviews.length === 0) {
    return [{ ...proposalRow, Record: 'Proposal' }];
  }

  return reviews.map((review) => ({
    ...proposalRow,
    Record: 'Review',
    'Review Phase': getReviewPhaseName({ reviewPhases, review }),
    Reviewer: review.reviewerName,
    'Reviewer Participant Number': review.reviewerParticipantNumber ?? '',
    'Reviewed At': review.submittedAt,
    ...resolveReviewAnswerValues({
      columns: reviewAnswerColumns,
      reviews: [review],
    }),
  }));
}

function getReviewPhaseName({
  reviewPhases,
  review,
}: {
  reviewPhases: ReviewPhaseForExport[];
  review: SubmittedReviewAnswers;
}): string {
  const phase = reviewPhases.find(({ phaseId }) => phaseId === review.phaseId);
  if (!phase) {
    throw new ValidationError(
      `Review phase ${review.phaseId} is not an exported review phase`,
    );
  }
  return phase.name;
}

const SOURCE_HEADER_PREFIX = 'Contributing Proposal: ';

const sourceRowKey = (key: string): string => `source:${key}`;

function buildSourceValues({
  source,
  customFieldColumns,
}: {
  source: ProposalExportSource;
  customFieldColumns: CustomFieldColumn[];
}) {
  const values = buildProposalValues({
    proposal: source.proposal,
    customFieldColumns,
  });
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [sourceRowKey(key), value]),
  );
}

function buildSourceRows<TRow extends object>({
  proposalRow,
  sources,
  sourceCustomFieldColumns,
}: {
  proposalRow: TRow;
  sources: ProposalExportSource[];
  sourceCustomFieldColumns: CustomFieldColumn[];
}) {
  if (sources.length === 0) {
    return [proposalRow];
  }
  return sources.map((source) => ({
    ...proposalRow,
    ...buildSourceValues({
      source,
      customFieldColumns: sourceCustomFieldColumns,
    }),
  }));
}

function buildProposalAndSourceReviewRows({
  proposalRow,
  row,
  sourceCustomFieldColumns,
  reviewPhases,
  reviewAnswerColumns,
}: {
  proposalRow: ReturnType<typeof buildProposalRow>;
  row: ProposalExportRow;
  sourceCustomFieldColumns: CustomFieldColumn[];
  reviewPhases: ReviewPhaseForExport[];
  reviewAnswerColumns: ReviewAnswerColumn[];
}) {
  // A proposal with sources but no review of its own gets only its source rows.
  const ownRows =
    row.reviews.length > 0 || row.sources.length === 0
      ? buildReviewRows({
          proposalRow,
          reviews: row.reviews,
          reviewPhases,
          reviewAnswerColumns,
        })
      : [];
  const sourceRows = row.sources.flatMap((source) =>
    buildReviewRows({
      proposalRow: {
        ...proposalRow,
        ...buildSourceValues({
          source,
          customFieldColumns: sourceCustomFieldColumns,
        }),
      },
      reviews: source.reviews,
      reviewPhases,
      reviewAnswerColumns,
    }),
  );
  return [...ownRows, ...sourceRows];
}

/** Every field when `selectedKeys` is absent, else the fields it names, in file order. */
function selectFields({
  fields,
  selectedKeys,
}: {
  fields: ProposalExportField[];
  selectedKeys?: string[];
}): ProposalExportField[] {
  if (!selectedKeys) {
    return fields;
  }
  const selected = new Set(selectedKeys);
  return fields.filter((field) => selected.has(field.key));
}

const toCustomFields = (
  customFieldColumns: CustomFieldColumn[],
): ProposalExportField[] =>
  customFieldColumns.map(({ key, header }) => ({
    key: toCustomFieldKey(key),
    label: header,
    listed: true,
  }));

/** The proposal's own columns: the selected fixed, template and link fields. */
function getProposalColumns({
  fixedFields,
  customFieldColumns,
  proposalFields,
}: {
  fixedFields: ProposalExportField[];
  customFieldColumns: CustomFieldColumn[];
  proposalFields?: string[];
}) {
  return selectFields({
    fields: [
      ...fixedFields,
      ...toCustomFields(customFieldColumns),
      ...PROPOSAL_EXPORT_LINK_FIELDS,
    ],
    selectedKeys: proposalFields,
  }).map(({ key, label }) => ({ key, header: label }));
}

/** The source columns: every fixed and template field, header prefixed. */
function getSourceColumns({
  sourceFixedFields,
  sourceCustomFieldColumns,
}: {
  sourceFixedFields: ProposalExportField[];
  sourceCustomFieldColumns: CustomFieldColumn[];
}) {
  return [
    ...sourceFixedFields,
    ...toCustomFields(sourceCustomFieldColumns),
  ].map(({ key, label }) => ({
    key: sourceRowKey(key),
    header: `${SOURCE_HEADER_PREFIX}${label}`,
  }));
}

export async function generateProposalsCsv({
  rows,
  reviewPhases,
  includePhasesWithoutReviews,
  includeReviews,
  includeSources,
  proposalFields,
  getProposalUrl,
  getProposalReviewsUrl,
}: {
  rows: ProposalExportRow[];
  /** The phases whose rubric has a requested field, in phase order. */
  reviewPhases: ReviewPhaseForExport[];
  /** Give each phase its columns even when no exported proposal has a submitted review in it. */
  includePhasesWithoutReviews: boolean;
  /** One row per submitted review, the sources' reviews included. Absent: one per proposal. */
  includeReviews?: boolean;
  /** One row per source, with the source's columns. Absent: no source columns. */
  includeSources?: boolean;
  /** Field keys of the proposal's own columns to write. Absent: every column. */
  proposalFields?: string[];
  /** The app URL of a proposal, from its profile id. */
  getProposalUrl: (proposalProfileId: string) => string;
  /** The app URL of a proposal's reviews page, from its profile id. */
  getProposalReviewsUrl: (proposalProfileId: string) => string;
}): Promise<string> {
  const reviewRecordColumns = includeReviews ? REVIEW_RECORD_COLUMNS : [];
  // `includePhasesWithoutReviews` is false only when the caller did not name the
  // review fields, which means every review; an empty list gives no phases.
  const isReviewRequested =
    includeReviews || !includePhasesWithoutReviews || reviewPhases.length > 0;
  const reviewLinkColumns = isReviewRequested ? REVIEW_LINK_COLUMNS : [];
  const fixedFields = getProposalExportFixedFields(
    rows.map((row) => row.proposal.formSchema),
  );
  const sourceProposals = rows.flatMap((row) =>
    row.sources.map((source) => source.proposal),
  );
  const sourceFixedFields = getProposalExportFixedFields(
    sourceProposals.map((source) => source.formSchema),
  );
  const usedHeaders = new Set<string>([
    ...fixedFields.map(({ label }) => label),
    ...LINK_FIELD_LABELS,
    ...reviewLinkColumns,
    ...reviewRecordColumns,
  ]);
  const customFieldColumns = collectCustomFieldColumns({
    proposals: rows.map((row) => row.proposal),
    usedHeaders,
  });
  const reviewAnswerColumns = collectReviewAnswerColumns({
    rows,
    reviewPhases,
    includePhasesWithoutReviews,
    usedHeaders,
  });
  // Prefixed later, so source headers only need to be unique among themselves.
  const sourceCustomFieldColumns = includeSources
    ? collectCustomFieldColumns({
        proposals: sourceProposals,
        usedHeaders: new Set(sourceFixedFields.map(({ label }) => label)),
      })
    : [];
  const sourceColumns = includeSources
    ? getSourceColumns({ sourceFixedFields, sourceCustomFieldColumns })
    : [];

  const csvRows = rows.flatMap((row) => {
    const proposalRow = buildProposalRow({
      row,
      customFieldColumns,
      getProposalUrl,
      getProposalReviewsUrl,
    });
    if (includeReviews && includeSources) {
      return buildProposalAndSourceReviewRows({
        proposalRow,
        row,
        sourceCustomFieldColumns,
        reviewPhases,
        reviewAnswerColumns,
      });
    }
    if (includeReviews) {
      return buildReviewRows({
        proposalRow,
        reviews: getRowReviews(row),
        reviewPhases,
        reviewAnswerColumns,
      });
    }
    const proposalRowWithAnswers = {
      ...proposalRow,
      ...resolveReviewAnswerValues({
        columns: reviewAnswerColumns,
        reviews: getRowReviews(row),
      }),
    };
    if (includeSources) {
      return buildSourceRows({
        proposalRow: proposalRowWithAnswers,
        sources: row.sources,
        sourceCustomFieldColumns,
      });
    }
    return [proposalRowWithAnswers];
  });

  return stringify(csvRows, {
    header: true,
    quoted: true,
    columns: [
      ...getProposalColumns({
        fixedFields,
        customFieldColumns,
        proposalFields,
      }),
      ...sourceColumns,
      ...toFixedColumns(reviewRecordColumns),
      ...reviewAnswerColumns.map(({ key, header }) => ({ key, header })),
      ...toFixedColumns(reviewLinkColumns),
    ],
  });
}
