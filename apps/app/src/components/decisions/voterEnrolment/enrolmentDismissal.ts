import { createSafeStorage } from '@/utils/safeStorage';

const storage = createSafeStorage(() => window.sessionStorage);

const keyFor = (instanceId: string) =>
  `voter-enrolment-dismissed:${instanceId}`;

export const readEnrolmentDismissal = (instanceId: string): boolean =>
  storage.getItem(keyFor(instanceId)) === '1';

export const writeEnrolmentDismissal = (instanceId: string) => {
  storage.setItem(keyFor(instanceId), '1');
};
