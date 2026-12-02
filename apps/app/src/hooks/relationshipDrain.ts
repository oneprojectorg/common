/**
 * Click coalescing for the proposal like/follow toggles.
 *
 * A burst of presses has to move the UI on every press while sending far fewer
 * requests than there were presses. This keeps, per target, what the user wants
 * and what was last sent, and runs one request at a time — re-reading the
 * intent after each one rather than queueing a request per click. Ten taps are
 * at most two requests: the one already going, and one to correct it.
 *
 * The state is module-scoped and keyed, not per hook instance: the same
 * proposal can be mounted twice at once (a card in the list and the detail
 * view), and two drains for one relationship would double the requests against
 * a 20-per-10s limit and race each other's reconciles.
 *
 * No React and no tRPC in here on purpose — everything it touches arrives
 * through `io`, so the loop is testable on its own.
 */

/** The outside world, re-supplied on every request so it can't go stale. */
export interface RelationshipDrainIo {
  /** Write `next` to the server. Rejecting ends the burst. */
  send: (next: boolean) => Promise<void>;
  /** Drop the optimistic state and refetch the truth. */
  reconcile: () => Promise<void>;
  onError: (error: unknown) => void;
}

/**
 * What became of one press once the burst it joined settled.
 *
 * - `applied`: the burst's final write landed and matches this press.
 * - `superseded`: the burst landed, but a later press reversed this one —
 *   the server holds the opposite of what this press asked for.
 * - `failed`: the burst's final write did not reach the server.
 */
export type RelationshipPressOutcome = 'applied' | 'superseded' | 'failed';

interface DrainState {
  /** What the user wants. `undefined` once the burst has been settled. */
  desired?: boolean;
  /** What was last written to the server during this burst. */
  sent?: boolean;
  /** Held for the whole loop, reconciles included. */
  draining: boolean;
  io: RelationshipDrainIo;
  /**
   * One waiter per press, flushed when the burst those presses joined
   * settles. Every caller gets the burst's real outcome against its own
   * intent — a press that found a drain already running must not resolve
   * before its intent was written, must not read success off a write that
   * then failed under callbacks a later render swapped in, and must not
   * hear `applied` when a later press reversed it.
   */
  waiters: Array<{
    desired: boolean;
    resolve: (outcome: RelationshipPressOutcome) => void;
  }>;
}

const drains = new Map<string, DrainState>();

/**
 * Record what the user wants for `key` and make sure a drain is running.
 *
 * Resolves when the burst this press joined settles, with this press's
 * outcome against the burst's final write. A reconcile failure is reported
 * through `onError` but does not flip the outcome: the write itself still
 * landed.
 */
export function requestRelationship(
  key: string,
  next: boolean,
  io: RelationshipDrainIo,
): Promise<RelationshipPressOutcome> {
  const state = drains.get(key) ?? {
    draining: false,
    io,
    waiters: [],
  };

  // Newest callbacks win: a running loop re-reads them each pass, so it sends
  // through the latest render's mutations rather than the ones it started with.
  state.io = io;
  state.desired = next;
  drains.set(key, state);

  const outcome = new Promise<RelationshipPressOutcome>((resolve) => {
    state.waiters.push({ desired: next, resolve });
  });

  void runDrain(key, state);

  return outcome;
}

async function runDrain(key: string, state: DrainState): Promise<void> {
  if (state.draining) {
    return;
  }

  state.draining = true;

  // Forget this burst, pull the truth back in, and answer everyone who pressed
  // during it. Stays inside the loop so a click that lands during the refetch
  // is picked up here rather than by a second drain racing the queries this
  // one just kicked off.
  const settle = async (succeeded: boolean) => {
    // What the server holds now: the last value this burst wrote.
    const final = state.sent;
    state.desired = undefined;
    state.sent = undefined;
    const waiters = state.waiters.splice(0);

    try {
      await state.io.reconcile();
    } catch (error) {
      // Reported, not folded into the outcome: the write already landed (or
      // already failed), and a waiter left unresolved here would hang its
      // caller forever.
      state.io.onError(error);
    } finally {
      for (const waiter of waiters) {
        // `sent` only advances on a successful write, so a waiter whose
        // desired state is what the server now holds gets `applied` even
        // when a later press's correcting write was the one that failed.
        waiter.resolve(
          final === waiter.desired
            ? 'applied'
            : succeeded
              ? 'superseded'
              : 'failed',
        );
      }
    }
  };

  try {
    while (state.desired !== undefined) {
      const target = state.desired;

      if (target === state.sent) {
        await settle(true);
        continue;
      }

      try {
        await state.io.send(target);
        state.sent = target;
      } catch (error) {
        state.io.onError(error);

        // `continue`, not `break`: settle() cleared the burst, so with no
        // further press the loop condition ends it here anyway — there is no
        // retry. A click that landed during the reconcile is the case `break`
        // got wrong; it couldn't start its own drain (the lease is still held)
        // and was dropped silently, leaving the cache flipped against the
        // server for the next press to read.
        await settle(false);
        continue;
      }
    }
  } finally {
    state.draining = false;

    // Nothing above throws past settle(), so leftovers here mean an exit no
    // one anticipated; answering `failed` beats hanging the callers.
    for (const waiter of state.waiters.splice(0)) {
      waiter.resolve('failed');
    }

    // Idle and empty — settle() cleared both fields — so drop it rather than
    // keep an entry per proposal the viewer has ever touched.
    if (state.desired === undefined && drains.get(key) === state) {
      drains.delete(key);
    }
  }
}
