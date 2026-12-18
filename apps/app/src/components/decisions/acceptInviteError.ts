import { getHttpStatus } from '@/utils/getHttpStatus';

export const needsShownNameToAccept = (error: unknown): boolean =>
  getHttpStatus(error) === 412;
