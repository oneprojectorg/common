import { stringify } from 'csv-stringify/sync';

import { ValidationError } from '../../../utils';
import type { ProposalDocumentContent } from '../getProposalDocumentsContent';
import { getProposalTemplateFieldOrder } from '../getProposalTemplateFieldOrder';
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
import type { ProposalTemplateSchema, XFormatPropertySchema } from '../types';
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
  | 'proposalTemplate'
> & {
  submittedBy?: Pick<NonNullable<Proposal['submittedBy']>, 'name'>;
  documentContent?: ProposalDocumentContent;
};

// A subset of the proposal on purpose: widening a source to the full proposal
// later must not break the writer.
type ProposalExportSource = Pick<Proposal, 'id' | 'profileId'> & {
  /** The source as a full proposal. Read only when the export includes sources. */
  proposal?: ProposalForExport;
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
      proposalTemplate: proposal.proposalTemplate ?? null,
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

/** One CSV column for a template field that isn't part of the fixed set above. */
interface CustomFieldColumn {
  key: string;
  header: string;
}

const customRowKey = (key: string): string => `custom:${key}`;

/**
 * One column per template field beyond the fixed set above, including
 * `short-text`/`long-text` fields: `collectProposalBodyDoc` folds those into
 * `Description` with no separator between them, so a second text field still
 * needs its own column to stay attributable to its own question.
 * `location` is excluded — it already has dedicated Address/Lat/Lng columns.
 */
function getCustomFieldColumns(
  proposalTemplate: ProposalTemplateSchema | null | undefined,
): CustomFieldColumn[] {
  if (!proposalTemplate?.properties) {
    return [];
  }

  const properties = proposalTemplate.properties;

  return getProposalTemplateFieldOrder(proposalTemplate)
    .rest.filter((key) => key !== 'location')
    .map((key) => ({
      key,
      header: getSchemaFieldTitle(properties[key], key),
    }));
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
  proposalTemplate: ProposalTemplateSchema | null,
  overrides: Record<string, unknown>,
  columns: CustomFieldColumn[],
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const { key } of columns) {
    // `Object.hasOwn`, not `key in` — `in` also matches inherited
    // `Object.prototype` keys (`toString`, ...), which a field key could
    // collide with.
    const raw = Object.hasOwn(overrides, key) ? overrides[key] : snapshot[key];
    values[customRowKey(key)] = formatCustomFieldValue(
      raw,
      proposalTemplate?.properties?.[key],
    );
  }
  return values;
}

// Flat one-column-per-field CSV row builder; the count is 17 independent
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
  const proposalTemplate = p.proposalTemplate ?? null;

  // One shared fragment walk for every overridable key, fixed and custom.
  const overrides =
    documentContent?.type === 'json'
      ? resolveDocumentFieldValues({
          fragments: documentContent.fragments,
          proposalTemplate,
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

  return {
    'Proposal ID': p.id,
    Code: p.shortCode ?? '',
    Title: p.profile?.name || '',
    Description: getDocumentDescription(p, snapshot),
    Budget: proposalData.budget?.amount ?? '',
    Currency: proposalData.budget?.currency ?? '',
    Categories: formatProposalCategories(proposalData.category),
    Address: proposalData.location?.address ?? '',
    Latitude: place?.lat ?? '',
    Longitude: place?.lng ?? '',
    Status: p.status,
    'Submitted By': p.submittedBy?.name || '',
    'Profile ID': p.profileId,
    Likes: p.likesCount || 0,
    Comments: p.commentsCount || 0,
    Followers: p.followersCount || 0,
    'Created At': p.createdAt ? new Date(p.createdAt).toISOString() : '',
    'Updated At': p.updatedAt ? new Date(p.updatedAt).toISOString() : '',
    ...resolveCustomFieldValues(
      snapshot,
      proposalTemplate,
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
  return {
    ...buildProposalValues({ proposal: p, customFieldColumns }),
    'Proposal Link': getProposalUrl(p.profileId),
    'Contributing Proposal Links': sources
      .map((source) => getProposalUrl(source.profileId))
      .join(', '),
    'Review Links': [
      { profileId: p.profileId, hasSubmittedReview: row.hasSubmittedReview },
      ...sources,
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
 * Cached by `processInstanceId`, not `proposalTemplate` identity: this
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
  const columnsByTemplate = new Map<string, CustomFieldColumn[]>();

  for (const p of proposals) {
    if (!p.proposalTemplate) {
      continue;
    }

    const templateKey = p.formSchemaId ?? p.processInstanceId;
    let templateColumns = columnsByTemplate.get(templateKey);
    if (!templateColumns) {
      templateColumns = getCustomFieldColumns(p.proposalTemplate);
      columnsByTemplate.set(templateKey, templateColumns);
    }

    for (const column of templateColumns) {
      if (columns.has(column.key)) {
        continue;
      }

      columns.set(column.key, {
        key: column.key,
        header: claimUniqueHeader({
          header: column.header,
          suffix: column.key,
          usedHeaders,
        }),
      });
    }
  }

  return [...columns.values()];
}

/** Adds `header` to `usedHeaders`, suffixed until it collides with no header already there. */
function claimUniqueHeader({
  header,
  suffix,
  usedHeaders,
}: {
  header: string;
  suffix: string;
  usedHeaders: Set<string>;
}): string {
  // Loop, not a single check-and-append — the fallback itself can already be
  // taken by another field's literal title.
  let uniqueHeader = header;
  while (usedHeaders.has(uniqueHeader)) {
    uniqueHeader = `${uniqueHeader} (${suffix})`;
  }
  usedHeaders.add(uniqueHeader);
  return uniqueHeader;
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
      const properties = phase.rubricTemplate.properties ?? {};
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

const PROPOSAL_COLUMNS = [
  'Proposal ID',
  'Code',
  'Title',
  'Description',
  'Budget',
  'Currency',
  'Categories',
  'Address',
  'Latitude',
  'Longitude',
  'Status',
  'Submitted By',
  'Profile ID',
  'Likes',
  'Comments',
  'Followers',
  'Created At',
  'Updated At',
];

const PROPOSAL_LINK_COLUMNS = ['Proposal Link', 'Contributing Proposal Links'];

const REVIEW_LINK_COLUMNS = ['Review Links'];

const REVIEW_RECORD_COLUMNS = [
  'Record',
  'Review Phase',
  'Reviewer',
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

function getSourceProposal(source: ProposalExportSource): ProposalForExport {
  if (!source.proposal) {
    throw new ValidationError(
      `Source ${source.id} was read without its proposal`,
    );
  }
  return source.proposal;
}

/** The source's proposal columns, keyed apart from the proposal's own. */
function buildSourceValues({
  source,
  customFieldColumns,
}: {
  source: ProposalExportSource;
  customFieldColumns: CustomFieldColumn[];
}) {
  const values = buildProposalValues({
    proposal: getSourceProposal(source),
    customFieldColumns,
  });
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [sourceRowKey(key), value]),
  );
}

/** One row per source, or one row without source cells when it has none. */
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

/**
 * The proposal's own review rows, then the review rows of each source. A
 * proposal with sources but no own review has only its source rows.
 */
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

/** The source columns: every proposal column, header prefixed. */
function getSourceColumns(sourceCustomFieldColumns: CustomFieldColumn[]) {
  return [
    ...PROPOSAL_COLUMNS.map((header) => ({ key: header, header })),
    ...sourceCustomFieldColumns.map(({ key, header }) => ({
      key: customRowKey(key),
      header,
    })),
  ].map(({ key, header }) => ({
    key: sourceRowKey(key),
    header: `${SOURCE_HEADER_PREFIX}${header}`,
  }));
}

export async function generateProposalsCsv({
  rows,
  reviewPhases,
  includePhasesWithoutReviews,
  includeReviews,
  includeSources,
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
  /** Write one row per source of each proposal, with the source's columns. Absent: no source columns. */
  includeSources?: boolean;
  /** The app URL of a proposal, from its profile id. */
  getProposalUrl: (proposalProfileId: string) => string;
  /** The app URL of a proposal's reviews page, from its profile id. */
  getProposalReviewsUrl: (proposalProfileId: string) => string;
}): Promise<string> {
  const reviewRecordColumns = includeReviews ? REVIEW_RECORD_COLUMNS : [];
  const usedHeaders = new Set<string>([
    ...PROPOSAL_COLUMNS,
    ...PROPOSAL_LINK_COLUMNS,
    ...REVIEW_LINK_COLUMNS,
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
        proposals: rows.flatMap((row) => row.sources.map(getSourceProposal)),
        usedHeaders: new Set(PROPOSAL_COLUMNS),
      })
    : [];
  const sourceColumns = includeSources
    ? getSourceColumns(sourceCustomFieldColumns)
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
      ...toFixedColumns(PROPOSAL_COLUMNS),
      ...customFieldColumns.map(({ key, header }) => ({
        key: customRowKey(key),
        header,
      })),
      ...toFixedColumns(PROPOSAL_LINK_COLUMNS),
      ...sourceColumns,
      ...toFixedColumns(reviewRecordColumns),
      ...reviewAnswerColumns.map(({ key, header }) => ({ key, header })),
      ...toFixedColumns(REVIEW_LINK_COLUMNS),
    ],
  });
}
