import { logger } from '@op/logging/client';

// Session-scoped: a voter who closes the dialog is not asked again on this
// visit, but is on the next one.
const keyFor = (instanceId: string) =>
  `voter-enrolment-dismissed:${instanceId}`;

export const readEnrolmentDismissal = (instanceId: string): boolean => {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    return window.sessionStorage.getItem(keyFor(instanceId)) === '1';
  } catch {
    return false;
  }
};

export const writeEnrolmentDismissal = (instanceId: string) => {
  try {
    window.sessionStorage.setItem(keyFor(instanceId), '1');
  } catch (error) {
    logger.warn('Failed to remember the enrolment dismissal', { error });
  }
};
