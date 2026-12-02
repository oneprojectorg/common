import {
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

/**
 * The proposal fields an admin can choose for a proposals export, in file
 * order: a subset of the fixed fields, then every template field.
 */
export function getListedProposalExportFields(
  proposalTemplate: ProposalTemplateSchema | null | undefined,
): ListedProposalExportField[] {
  return getProposalExportFields(proposalTemplate).flatMap(
    ({ key, label, locked }): ListedProposalExportField[] => {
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

/** The keys to export for a choice, in list order. A locked field is always chosen. */
export function getChosenProposalExportFieldKeys({
  fields,
  choice,
  chosenKeys,
}: {
  fields: ListedProposalExportField[];
  choice: ProposalExportFieldsChoice;
  chosenKeys: ReadonlySet<string>;
}): string[] {
  return fields
    .filter(
      ({ key, locked }) => choice === 'all' || locked || chosenKeys.has(key),
    )
    .map(({ key }) => key);
}
