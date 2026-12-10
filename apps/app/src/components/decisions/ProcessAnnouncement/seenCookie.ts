import { hasSkipCookie, setSkipCookie } from '../skipCookie';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * This browser's memory that an account has met the process-creation
 * announcement. The account's notification row is the record; the cookie only
 * saves asking for it on every page. Named for the account, so a browser that
 * two people share remembers each of them apart.
 */
export const getProcessAnnouncementCookieName = (authUserId: string) =>
  `seen-process-announcement-${authUserId}`;

export const hasProcessAnnouncementCookie = (authUserId: string): boolean =>
  hasSkipCookie(getProcessAnnouncementCookieName(authUserId));

export const setProcessAnnouncementCookie = (authUserId: string) => {
  setSkipCookie(getProcessAnnouncementCookieName(authUserId), ONE_YEAR_SECONDS);
};
