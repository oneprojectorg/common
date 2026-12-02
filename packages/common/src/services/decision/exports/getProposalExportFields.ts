import { getProposalTemplateFieldOrder } from '../getProposalTemplateFieldOrder';
import { getSchemaFieldTitle } from '../proposalDataSchema';
import type { ProposalTemplateSchema } from '../types';

/** A proposal column of the proposals export. */
export interface ProposalExportField {
  /** A camelCase name, or `custom:<template field key>` for a template field. */
  key: string;
  /** The English CSV header. */
  label: string;
  /** Written whatever the field selection. */
  locked: boolean;
}

export const PROPOSAL_EXPORT_FIXED_FIELDS = [
  { key: 'proposalId', label: 'Proposal ID', locked: true },
  { key: 'code', label: 'Code', locked: false },
  { key: 'title', label: 'Title', locked: true },
  { key: 'description', label: 'Description', locked: false },
  { key: 'budget', label: 'Budget', locked: false },
  { key: 'currency', label: 'Currency', locked: false },
  { key: 'categories', label: 'Categories', locked: false },
  { key: 'address', label: 'Address', locked: false },
  { key: 'latitude', label: 'Latitude', locked: false },
  { key: 'longitude', label: 'Longitude', locked: false },
  { key: 'status', label: 'Status', locked: false },
  { key: 'submittedBy', label: 'Submitted By', locked: false },
  { key: 'profileId', label: 'Profile ID', locked: false },
  { key: 'likes', label: 'Likes', locked: false },
  { key: 'comments', label: 'Comments', locked: false },
  { key: 'followers', label: 'Followers', locked: false },
  { key: 'createdAt', label: 'Created At', locked: false },
  { key: 'updatedAt', label: 'Updated At', locked: false },
] as const satisfies readonly ProposalExportField[];

export const PROPOSAL_EXPORT_LINK_FIELDS = [
  { key: 'proposalLink', label: 'Proposal Link', locked: false },
  {
    key: 'contributingProposalLinks',
    label: 'Contributing Proposal Links',
    locked: false,
  },
] as const satisfies readonly ProposalExportField[];

export type ProposalExportFixedFieldKey =
  (typeof PROPOSAL_EXPORT_FIXED_FIELDS)[number]['key'];

export type ProposalExportLinkFieldKey =
  (typeof PROPOSAL_EXPORT_LINK_FIELDS)[number]['key'];

const CUSTOM_FIELD_KEY_PREFIX = 'custom:';

export const toCustomFieldKey = (templateFieldKey: string): string =>
  `${CUSTOM_FIELD_KEY_PREFIX}${templateFieldKey}`;

/** The template field key of a custom field's key, or `undefined` for a fixed or link field. */
export function getTemplateFieldKey(fieldKey: string): string | undefined {
  return fieldKey.startsWith(CUSTOM_FIELD_KEY_PREFIX)
    ? fieldKey.slice(CUSTOM_FIELD_KEY_PREFIX.length)
    : undefined;
}

/**
 * The proposal columns of the proposals export for a proposal template, in
 * file order: the fixed columns, one column per template field, the links.
 */
export function getProposalExportFields(
  proposalTemplate: ProposalTemplateSchema | null | undefined,
): ProposalExportField[] {
  const usedLabels = new Set<string>(
    PROPOSAL_EXPORT_FIXED_FIELDS.map(({ label }) => label),
  );

  return [
    ...PROPOSAL_EXPORT_FIXED_FIELDS,
    ...getCustomFields({ proposalTemplate, usedLabels }),
    ...PROPOSAL_EXPORT_LINK_FIELDS,
  ];
}

/** Adds `header` to `usedHeaders`, suffixed until it collides with no header already there. */
export function claimUniqueHeader({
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

/**
 * One field per template field beyond the fixed set, including
 * `short-text`/`long-text` fields: `collectProposalBodyDoc` folds those into
 * `Description` with no separator between them, so a second text field still
 * needs its own column to stay attributable to its own question.
 * `location` is excluded — it already has dedicated Address/Lat/Lng columns.
 */
function getCustomFields({
  proposalTemplate,
  usedLabels,
}: {
  proposalTemplate: ProposalTemplateSchema | null | undefined;
  usedLabels: Set<string>;
}): ProposalExportField[] {
  if (!proposalTemplate?.properties) {
    return [];
  }

  const properties = proposalTemplate.properties;

  return getProposalTemplateFieldOrder(proposalTemplate)
    .rest.filter((key) => key !== 'location')
    .map((key) => ({
      key: toCustomFieldKey(key),
      label: claimUniqueHeader({
        header: getSchemaFieldTitle(properties[key], key),
        suffix: key,
        usedHeaders: usedLabels,
      }),
      locked: false,
    }));
}
