/**
 * Serializes saves so changes land in click order, and merges changes made
 * while a save is in flight into the next one, so a burst of switch flips
 * costs at most two requests instead of one per flip.
 */
export const createSaveQueue = <T>({
  run,
  merge,
  onIdle,
}: {
  run: (item: T) => Promise<unknown>;
  merge: (pending: T, next: T) => T;
  onIdle: () => void;
}) => {
  let pending: T | undefined;
  let draining = false;

  const drain = async () => {
    draining = true;
    while (pending !== undefined) {
      const item = pending;
      pending = undefined;
      try {
        await run(item);
      } catch {
        // The caller's error state reports it; the idle refetch restores server truth.
      }
    }
    draining = false;
    onIdle();
  };

  return (item: T): void => {
    pending = pending === undefined ? item : merge(pending, item);
    if (!draining) {
      void drain();
    }
  };
};
