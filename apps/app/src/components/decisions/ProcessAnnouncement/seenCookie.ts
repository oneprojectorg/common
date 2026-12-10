import { hasSkipCookie, setSkipCookie } from '../skipCookie';

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

// Per-account cache of the notification row, to save asking on every page.
const cookieName = (authUserId: string) =>
  `seen-process-announcement-${authUserId}`;

export const hasProcessAnnouncementCookie = (authUserId: string): boolean =>
  hasSkipCookie(cookieName(authUserId));

export const setProcessAnnouncementCookie = (authUserId: string) => {
  setSkipCookie(cookieName(authUserId), ONE_YEAR_SECONDS);
};
