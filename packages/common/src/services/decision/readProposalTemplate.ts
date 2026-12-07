import type { ProposalTemplateSchema } from './types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const isProposalTemplate = (
  value: unknown,
): value is ProposalTemplateSchema =>
  isRecord(value) &&
  (value.properties === undefined || isRecord(value.properties)) &&
  (value['x-field-order'] === undefined ||
    (Array.isArray(value['x-field-order']) &&
      value['x-field-order'].every((field) => typeof field === 'string')));

/**
 * The proposal template held under `proposalTemplate` in an instance's data
 * or a process's schema, if any.
 */
export const readProposalTemplate = (
  data: unknown,
): ProposalTemplateSchema | null =>
  isRecord(data) && isProposalTemplate(data.proposalTemplate)
    ? data.proposalTemplate
    : null;
