import { PROCESS_TYPES, type ProcessType } from '@op/common/client';

/** `?type=` on the wizard's path opens it with the process type already picked. */
const TYPE_PARAM = 'type';

export const wizardPathForType = (type: ProcessType) =>
  `/decisions/new?${TYPE_PARAM}=${type}`;

/** The type a link picked, or `null` for none or one the wizard doesn't know. */
export function readLinkedType(params: URLSearchParams): ProcessType | null {
  const value = params.get(TYPE_PARAM);

  return PROCESS_TYPES.find((type) => type === value) ?? null;
}
