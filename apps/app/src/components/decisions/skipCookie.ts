const SKIP_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export const hasSkipCookie = (name: string): boolean => {
  if (typeof document === 'undefined') {
    return false;
  }
  return document.cookie
    .split('; ')
    .some((cookie) => cookie.startsWith(`${name}=`));
};

export const setSkipCookie = (
  name: string,
  maxAgeSeconds: number = SKIP_COOKIE_MAX_AGE_SECONDS,
) => {
  document.cookie = `${name}=1; path=/; max-age=${maxAgeSeconds}; SameSite=Lax`;
};

export const getFormSkipCookieName = ({
  formId,
  participantProfileId,
}: {
  formId: string;
  participantProfileId: string;
}) => `form-skipped-${formId}-${participantProfileId}`;
