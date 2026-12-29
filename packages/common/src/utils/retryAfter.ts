const RETRY_AFTER_PATTERN = /after (\d+) seconds?/;

/**
 * Reads the wait out of a Supabase Auth send refusal, such as "For security
 * purposes, you can only request this after 7 seconds." The hourly send cap
 * gives no wait, so its message yields `undefined`.
 */
export const getRetryAfterSeconds = (message: string): number | undefined => {
  const seconds = Number(RETRY_AFTER_PATTERN.exec(message)?.[1]);

  return Number.isInteger(seconds) && seconds > 0 ? seconds : undefined;
};
