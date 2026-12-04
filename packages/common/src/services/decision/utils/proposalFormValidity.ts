import { SYSTEM_FIELD_KEYS } from '../getProposalTemplateFieldOrder';
import { parseSchemaOptions } from '../proposalDataSchema';
import type { ProposalTemplateSchema, XFormatPropertySchema } from '../types';

export const PROPOSAL_TITLE_FIELD = 'title';

export type ProposalFieldIssue =
  | 'labelRequired'
  | 'optionsMinimum'
  | 'optionsEmpty';

// The formats the form editor shows as editable fields.
const EDITABLE_FORMATS = new Set([
  'short-text',
  'long-text',
  'dropdown',
  'location',
]);

// The editor cannot change these, so it never flags them; budget stays editable.
const LOCKED_FIELD_KEYS = new Set(
  [...SYSTEM_FIELD_KEYS].filter((key) => key !== 'budget'),
);

/** What the form editor flags on one field; empty when the field is fine. */
export function getProposalFieldIssues(
  field: XFormatPropertySchema | undefined,
): ProposalFieldIssue[] {
  const format = field?.['x-format'];
  if (!field || typeof format !== 'string' || !EDITABLE_FORMATS.has(format)) {
    return [];
  }

  const issues: ProposalFieldIssue[] = [];
  if (!field.title?.trim()) {
    issues.push('labelRequired');
  }
  if (format === 'dropdown') {
    const options = parseSchemaOptions(field);
    if (options.length < 2) {
      issues.push('optionsMinimum');
    }
    if (options.some(({ value }) => !String(value).trim())) {
      issues.push('optionsEmpty');
    }
  }
  return issues;
}

/**
 * A form proposals can be written under: a required title, at least one
 * other question, and no field the form editor flags.
 */
export function isProposalFormValid(
  form: ProposalTemplateSchema | null | undefined,
): boolean {
  const properties = form?.properties ?? {};
  const keys = Object.keys(properties);

  return (
    properties[PROPOSAL_TITLE_FIELD] !== undefined &&
    (form?.required ?? []).includes(PROPOSAL_TITLE_FIELD) &&
    keys.some((key) => key !== PROPOSAL_TITLE_FIELD) &&
    keys.every(
      (key) =>
        LOCKED_FIELD_KEYS.has(key) ||
        getProposalFieldIssues(properties[key]).length === 0,
    )
  );
}
