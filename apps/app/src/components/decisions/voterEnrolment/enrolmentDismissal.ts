import { createSafeStorage } from '@/utils/safeStorage';

// Session-scoped: a voter who closes the dialog is not asked again on this
// visit, but is on the next one.
const storage = createSafeStorage(() => window.sessionStorage);

const keyFor = (instanceId: string) =>
  `voter-enrolment-dismissed:${instanceId}`;

export const readEnrolmentDismissal = (instanceId: string): boolean =>
  storage.getItem(keyFor(instanceId)) === '1';

export const writeEnrolmentDismissal = (instanceId: string) => {
  storage.setItem(keyFor(instanceId), '1');
};
