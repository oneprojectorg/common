import {
  type ProposalExportFixedFieldKey,
  type ProposalExportFixedFieldType,
  type ProposalTemplateSchema,
  getProposalExportFields,
  getTemplateFieldKey,
} from '@op/common/client';

import { type FieldType, getFieldType } from './proposalTemplate';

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
  proposalTemplate: ProposalTemplateSchema | null | undefined,
): ListedProposalExportField[] {
  return getProposalExportFields(proposalTemplate)
    .filter(({ listed }) => listed)
    .map(({ key, label, type }) => ({
      key,
      label,
      locked: LOCKED_FIELD_KEYS.has(key),
      type: type ?? getTemplateFieldType({ proposalTemplate, key }),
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
 * `all` also sends the fields the list does not show. `chosen` sends each
 * chosen field with the fields that complete its answer.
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
  const companionsByKey = new Map(
    getProposalExportFields(null).map(({ key, companions }) => [
      key,
      companions ?? [],
    ]),
  );
  const chosen = getChosenProposalExportFieldKeys({
    fields: getListedProposalExportFields(proposalTemplate),
    chosenKeys,
  }).flatMap((key) => [key, ...(companionsByKey.get(key) ?? [])]);
  return [...new Set<string>([...ALWAYS_SENT_FIELD_KEYS, ...chosen])];
}

function getTemplateFieldType({
  proposalTemplate,
  key,
}: {
  proposalTemplate: ProposalTemplateSchema | null | undefined;
  key: string;
}): FieldType | undefined {
  const templateFieldKey = getTemplateFieldKey(key);
  if (!proposalTemplate || templateFieldKey === undefined) {
    return undefined;
  }
  return getFieldType(proposalTemplate, templateFieldKey);
}
