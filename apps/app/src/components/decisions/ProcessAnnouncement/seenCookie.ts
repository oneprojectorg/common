import { hasSkipCookie, setSkipCookie } from '../skipCookie';

/**
 * Whether this browser has met the process-creation announcement. A cookie, so
 * it is per browser rather than per account: another device or a cleared
 * browser sees the announcement once more.
 */
const PROCESS_ANNOUNCEMENT_COOKIE = 'seen-process-announcement';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export const hasSeenProcessAnnouncement = (): boolean =>
  hasSkipCookie(PROCESS_ANNOUNCEMENT_COOKIE);

/**
 * Records the announcement as seen, and reports whether the browser kept the
 * cookie. One that blocks cookies never keeps it, so the caller must not show
 * the announcement: it would come back on every visit.
 */
export const markProcessAnnouncementSeen = (): boolean => {
  setSkipCookie(PROCESS_ANNOUNCEMENT_COOKIE, ONE_YEAR_SECONDS);

  return hasSeenProcessAnnouncement();
};
