import { useCallback, useEffect, useState } from 'react';

/**
 * Seconds the resend button waits after a send. Each is at least the hosted
 * per-user interval (email 10 s; SMS uses GoTrue's default), so a press at
 * zero is never refused for timing.
 */
export const RESEND_COOLDOWN_SECONDS = { email: 30, phone: 60 } as const;

const TICK_MS = 250;

/**
 * Counts down to when another code may be sent. Derived from a timestamp, so
 * a throttled background tab still shows the right time when it returns.
 */
export const useResendCooldown = () => {
  const [availableAt, setAvailableAt] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (availableAt === null) {
      return;
    }

    const getLeft = () =>
      Math.max(0, Math.ceil((availableAt - Date.now()) / 1000));
    let shown = getLeft();

    const interval = setInterval(() => {
      const left = getLeft();
      if (left !== shown) {
        shown = left;
        setSecondsLeft(left);
      }

      if (left === 0) {
        setAvailableAt(null);
      }
    }, TICK_MS);

    return () => clearInterval(interval);
  }, [availableAt]);

  const start = useCallback((seconds: number) => {
    setAvailableAt(Date.now() + seconds * 1000);
    setSecondsLeft(seconds);
  }, []);

  const reset = useCallback(() => {
    setAvailableAt(null);
    setSecondsLeft(0);
  }, []);

  return { secondsLeft, start, reset };
};
