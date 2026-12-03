import {
  type ProposalExportFixedFieldKey,
  type ProposalTemplateSchema,
  getProposalExportFields,
} from '@op/common/client';

import { type FieldType, getFieldType } from './proposalTemplate';

/** A template field type, or the type of a fixed field that no template field has. */
export type ProposalExportFieldType =
  | FieldType
  | 'number'
  | 'person'
  | 'setByCommon'
  | 'dateSetByCommon';

export interface ListedProposalExportField {
  key: string;
  /** The English CSV header. */
  label: string;
  locked: boolean;
  /** Omitted when the template does not say. */
  type?: ProposalExportFieldType;
}

/** Every listed field, or only the chosen ones. */
export type ProposalExportFieldsChoice = 'all' | 'chosen';

const LISTED_FIXED_FIELD_TYPES = new Map<string, ProposalExportFieldType>([
  ['title', 'short_text'],
  ['description', 'long_text'],
  ['budget', 'number'],
  ['categories', 'dropdown'],
  ['address', 'location'],
  ['status', 'setByCommon'],
  ['submittedBy', 'person'],
  ['createdAt', 'dateSetByCommon'],
]);

const CUSTOM_FIELD_KEY_PREFIX = 'custom:';

/** Checked and disabled in the field list. */
const LOCKED_FIELD_KEYS: ReadonlySet<string> =
  new Set<ProposalExportFixedFieldKey>(['title']);

/** Sent with every chosen set, so each row of the file stays identifiable. */
const ALWAYS_SENT_FIELD_KEYS: ProposalExportFixedFieldKey[] = [
  'proposalId',
  'title',
];

/**
 * The proposal fields an admin can choose for a proposals export, in file
 * order: a subset of the fixed fields, then every template field.
 */
export function getListedProposalExportFields(
  proposalTemplate: ProposalTemplateSchema | null | undefined,
): ListedProposalExportField[] {
  return getProposalExportFields(proposalTemplate).flatMap(
    ({ key, label }): ListedProposalExportField[] => {
      const locked = LOCKED_FIELD_KEYS.has(key);
      const fixedType = LISTED_FIXED_FIELD_TYPES.get(key);
      if (fixedType) {
        return [{ key, label, locked, type: fixedType }];
      }
      if (!key.startsWith(CUSTOM_FIELD_KEY_PREFIX)) {
        return [];
      }
      const type = proposalTemplate
        ? getFieldType(
            proposalTemplate,
            key.slice(CUSTOM_FIELD_KEY_PREFIX.length),
          )
        : undefined;
      return [{ key, label, locked, type }];
    },
  );
}

/** The chosen keys in list order. A locked field is always chosen. */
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
 * The keys an export sends for a choice. `all` sends every field the file can
 * hold, the fields the list does not show included; `chosen` sends Proposal ID,
 * Title and the chosen listed fields.
 */
export function getExportedProposalFieldKeys({
  proposalTemplate,
  choice,
  chosenKeys,
}: {
  proposalTemplate: ProposalTemplateSchema | null | undefined;
  choice: ProposalExportFieldsChoice;
  chosenKeys: ReadonlySet<string>;
}): string[] {
  if (choice === 'all') {
    return getProposalExportFields(proposalTemplate).map(({ key }) => key);
  }
  const chosen = getChosenProposalExportFieldKeys({
    fields: getListedProposalExportFields(proposalTemplate),
    chosenKeys,
  });
  return [...new Set<string>([...ALWAYS_SENT_FIELD_KEYS, ...chosen])];
}
