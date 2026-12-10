import { hasSkipCookie, setSkipCookie } from '../skipCookie';

/**
 * This browser's memory that its account has met the process-creation
 * announcement. The account's notification row is the record; the cookie only
 * saves asking for it on every page. A browser that keeps no cookies asks each
 * time and gets the same answer.
 */
const PROCESS_ANNOUNCEMENT_COOKIE = 'seen-process-announcement';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export const remembersProcessAnnouncementSeen = (): boolean =>
  hasSkipCookie(PROCESS_ANNOUNCEMENT_COOKIE);

export const rememberProcessAnnouncementSeen = () => {
  setSkipCookie(PROCESS_ANNOUNCEMENT_COOKIE, ONE_YEAR_SECONDS);
};
