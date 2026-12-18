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
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (availableAt === null) {
      return;
    }

    const interval = setInterval(() => {
      const current = Date.now();
      setNow(current);

      if (current >= availableAt) {
        setAvailableAt(null);
      }
    }, TICK_MS);

    return () => clearInterval(interval);
  }, [availableAt]);

  const start = useCallback((seconds: number) => {
    const current = Date.now();
    setNow(current);
    setAvailableAt(current + seconds * 1000);
  }, []);

  const reset = useCallback(() => {
    setAvailableAt(null);
  }, []);

  const secondsLeft =
    availableAt === null
      ? 0
      : Math.max(0, Math.ceil((availableAt - now) / 1000));

  return { secondsLeft, start, reset };
};
