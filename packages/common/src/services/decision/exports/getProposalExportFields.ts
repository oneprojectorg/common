import { getFormSchemaFieldOrder } from '../getFormSchemaFieldOrder';
import { getSchemaFieldTitle } from '../proposalDataSchema';
import { templateCollectsLocationNote } from '../templateLocation';
import type { FormJsonSchema } from '../types';

export type ProposalExportFixedFieldType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'dropdown'
  | 'location'
  | 'setByCommon'
  | 'person'
  | 'dateSetByCommon';

export interface ProposalExportField {
  /** A camelCase name, or `custom:<template field key>` for a template field. */
  key: string;
  /** The English CSV header. */
  label: string;
  /** A field picker offers it. */
  listed: boolean;
  /** The picker's type for a fixed field. A template field's type comes from the template. */
  type?: ProposalExportFixedFieldType;
  /** Keys a picker sends with the field, so its answer stays complete. */
  companions?: readonly string[];
}

export const PROPOSAL_EXPORT_FIXED_FIELDS = [
  { key: 'proposalId', label: 'Proposal ID', listed: false },
  { key: 'code', label: 'Code', listed: false },
  { key: 'title', label: 'Title', listed: true, type: 'short_text' },
  {
    key: 'description',
    label: 'Description',
    listed: true,
    type: 'long_text',
  },
  {
    key: 'budget',
    label: 'Budget',
    listed: true,
    type: 'number',
    companions: ['currency'],
  },
  { key: 'currency', label: 'Currency', listed: false },
  { key: 'categories', label: 'Categories', listed: true, type: 'dropdown' },
  {
    key: 'address',
    label: 'Address',
    listed: true,
    type: 'location',
    companions: ['locationNote', 'latitude', 'longitude'],
  },
  { key: 'locationNote', label: 'Location Note', listed: false },
  { key: 'latitude', label: 'Latitude', listed: false },
  { key: 'longitude', label: 'Longitude', listed: false },
  { key: 'status', label: 'Status', listed: true, type: 'setByCommon' },
  {
    key: 'submittedBy',
    label: 'Submitted By',
    listed: true,
    type: 'person',
    companions: ['participantNumber'],
  },
  { key: 'participantNumber', label: 'Participant Number', listed: false },
  { key: 'profileId', label: 'Profile ID', listed: false },
  { key: 'likes', label: 'Likes', listed: false },
  { key: 'comments', label: 'Comments', listed: false },
  { key: 'followers', label: 'Followers', listed: false },
  {
    key: 'createdAt',
    label: 'Created At',
    listed: true,
    type: 'dateSetByCommon',
  },
  { key: 'updatedAt', label: 'Updated At', listed: false },
] as const satisfies readonly ProposalExportField[];

export const PROPOSAL_EXPORT_LINK_FIELDS = [
  { key: 'proposalLink', label: 'Proposal Link', listed: false },
  {
    key: 'contributingProposalLinks',
    label: 'Contributing Proposal Links',
    listed: false,
  },
] as const satisfies readonly ProposalExportField[];

export type ProposalExportFixedFieldKey =
  (typeof PROPOSAL_EXPORT_FIXED_FIELDS)[number]['key'];

export type ProposalExportLinkFieldKey =
  (typeof PROPOSAL_EXPORT_LINK_FIELDS)[number]['key'];

const CUSTOM_FIELD_KEY_PREFIX = 'custom:';

export const toCustomFieldKey = (templateFieldKey: string): string =>
  `${CUSTOM_FIELD_KEY_PREFIX}${templateFieldKey}`;

/** `undefined` for a fixed or link field. */
export function getTemplateFieldKey(fieldKey: string): string | undefined {
  return fieldKey.startsWith(CUSTOM_FIELD_KEY_PREFIX)
    ? fieldKey.slice(CUSTOM_FIELD_KEY_PREFIX.length)
    : undefined;
}

/** The proposal columns for a template, in file order. */
export function getProposalExportFields(
  formSchema: FormJsonSchema | null | undefined,
): ProposalExportField[] {
  const fixedFields = getProposalExportFixedFields([formSchema]);
  const usedLabels = new Set<string>(fixedFields.map(({ label }) => label));

  return [
    ...fixedFields,
    ...getCustomFields({ formSchema, usedLabels }),
    ...PROPOSAL_EXPORT_LINK_FIELDS,
  ];
}

export function getProposalExportFixedFields(
  formSchemas: (FormJsonSchema | null | undefined)[],
): ProposalExportField[] {
  if (formSchemas.some(templateCollectsLocationNote)) {
    return [...PROPOSAL_EXPORT_FIXED_FIELDS];
  }
  return PROPOSAL_EXPORT_FIXED_FIELDS.filter(
    ({ key }) => key !== 'locationNote',
  );
}

export function claimUniqueHeader({
  header,
  suffix,
  usedHeaders,
}: {
  header: string;
  suffix: string;
  usedHeaders: Set<string>;
}): string {
  // A loop: the suffixed header can be another field's literal title.
  let uniqueHeader = header;
  while (usedHeaders.has(uniqueHeader)) {
    uniqueHeader = `${uniqueHeader} (${suffix})`;
  }
  usedHeaders.add(uniqueHeader);
  return uniqueHeader;
}

// Text fields get their own column too: `Description` joins them with no
// separator. `location` is left out: Address, Latitude and Longitude hold it.
function getCustomFields({
  formSchema,
  usedLabels,
}: {
  formSchema: FormJsonSchema | null | undefined;
  usedLabels: Set<string>;
}): ProposalExportField[] {
  if (!formSchema?.properties) {
    return [];
  }

  const properties = formSchema.properties;

  return getFormSchemaFieldOrder(formSchema)
    .customKeys.filter((key) => key !== 'location')
    .map((key) => ({
      key: toCustomFieldKey(key),
      label: claimUniqueHeader({
        header: getSchemaFieldTitle(properties[key], key),
        suffix: key,
        usedHeaders: usedLabels,
      }),
      listed: true,
    }));
}
