import {
  type ProposalExportFixedFieldKey,
  type ProposalExportFixedFieldType,
  type FormJsonSchema,
  type XFormat,
  getProposalExportFields,
  getTemplateFieldKey,
  toCustomFieldKey,
} from '@op/common/client';

import { TEXT_FORMATS } from './proposalContentUtils';
import { type FieldType, getFieldType } from './proposalFormSchema';
import type { ProposalExportFormat } from './usePrintProposalsRun';

export type ProposalExportFieldType = FieldType | ProposalExportFixedFieldType;

export interface ListedProposalExportField {
  key: string;
  label: string;
  locked: boolean;
  type?: ProposalExportFieldType;
}

export type ProposalExportFieldsChoice = 'all' | 'chosen';

/** The fields checked the first time an admin chooses fields. */
export const DEFAULT_CHOSEN_PROPOSAL_EXPORT_FIELD_KEYS: ReadonlySet<string> =
  new Set(['title', 'description']);

/** Checked and disabled in the field list. */
const LOCKED_FIELD_KEYS: ReadonlySet<string> =
  new Set<ProposalExportFixedFieldKey>(['title']);

/** Sent with every chosen set, so each row of the file stays identifiable. */
const ALWAYS_SENT_FIELD_KEYS: ProposalExportFixedFieldKey[] = [
  'proposalId',
  'title',
];

export function getListedProposalExportFields(
  formSchema: FormJsonSchema | null | undefined,
): ListedProposalExportField[] {
  return getProposalExportFields(formSchema)
    .filter(({ listed }) => listed)
    .map(({ key, label, type }) => ({
      key,
      label,
      locked: LOCKED_FIELD_KEYS.has(key),
      type: type ?? getTemplateFieldType({ formSchema, key }),
    }));
}

export function getChosenProposalExportFieldKeys({
  fields,
  chosenKeys,
}: {
  fields: ListedProposalExportField[];
  chosenKeys: ReadonlySet<string>;
}): string[] {
  return fields
    .filter(({ key, locked }) => locked || chosenKeys.has(key))
    .map(({ key }) => key);
}

/**
 * `all` sends no keys, so the file holds every column, also for proposals
 * written under another template. `chosen` sends each chosen field with the
 * fields that complete its answer.
 */
export function getExportedProposalFieldKeys({
  choice,
  chosenKeys,
}: {
  choice: ProposalExportFieldsChoice;
  chosenKeys: ReadonlySet<string>;
}): string[] | undefined {
  if (choice === 'all') {
    return undefined;
  }
  // Without a template the list holds only the fixed and link fields.
  const fieldsByKey = new Map(
    getProposalExportFields(null).map((field) => [field.key, field]),
  );
  const chosen = [...chosenKeys].flatMap((key) => {
    if (getTemplateFieldKey(key) !== undefined) {
      return [key];
    }
    const field = fieldsByKey.get(key);
    return field?.listed ? [key, ...(field.companions ?? [])] : [];
  });
  return [...new Set<string>([...ALWAYS_SENT_FIELD_KEYS, ...chosen])];
}

/** Whether a proposal view shows the part that an export field names. Without keys, it shows every part. */
export function isProposalExportFieldShown({
  shownFieldKeys,
  key,
}: {
  shownFieldKeys?: ReadonlySet<string>;
  key: ProposalExportFixedFieldKey;
}): boolean {
  return !shownFieldKeys || shownFieldKeys.has(key);
}

/**
 * Whether a proposal view shows a template field. As in the file, the Address
 * columns hold a location and Description holds the text of each text field.
 */
export function isTemplateFieldShown({
  shownFieldKeys,
  field,
}: {
  shownFieldKeys?: ReadonlySet<string>;
  field: { key: string; format: XFormat };
}): boolean {
  if (!shownFieldKeys) {
    return true;
  }
  if (field.format === 'location') {
    return shownFieldKeys.has('address');
  }
  return (
    shownFieldKeys.has(toCustomFieldKey(field.key)) ||
    (TEXT_FORMATS.has(field.format) && shownFieldKeys.has('description'))
  );
}

function getTemplateFieldType({
  formSchema,
  key,
}: {
  formSchema: FormJsonSchema | null | undefined;
  key: string;
}): FieldType | undefined {
  const templateFieldKey = getTemplateFieldKey(key);
  if (!formSchema || templateFieldKey === undefined) {
    return undefined;
  }
  return getFieldType(formSchema, templateFieldKey);
}
