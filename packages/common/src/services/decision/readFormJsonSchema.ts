import { isRecord } from '../../utils/isRecord';
import type { FormJsonSchema } from './types';

export const isFormJsonSchema = (value: unknown): value is FormJsonSchema =>
  isRecord(value) &&
  (value.properties === undefined || isRecord(value.properties)) &&
  (value['x-field-order'] === undefined ||
    (Array.isArray(value['x-field-order']) &&
      value['x-field-order'].every((field) => typeof field === 'string')));

/**
 * The legacy form held under the stored `proposalTemplate` key of an
 * instance's data or a process's schema, if any.
 */
export const readFormJsonSchema = (data: unknown): FormJsonSchema | null =>
  isRecord(data) && isFormJsonSchema(data.proposalTemplate)
    ? data.proposalTemplate
    : null;
