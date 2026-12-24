import { configureFastCheck } from '@op/vitest-config/fast-check';
import { afterAll, vi } from 'vitest';

// FC_NUM_RUNS and FC_SEED, as in @op/common (see its testing/README.md).
configureFastCheck();

/**
 * Browser APIs that jsdom lacks and that app dependencies call on their own
 * (`js.foresight` at import via `@/lib/i18n`, `input-otp` on a timer).
 * Loaded for every test; only acts when the file opted into jsdom.
 */
if (typeof window !== 'undefined') {
  document.elementFromPoint = () => null;

  vi.stubGlobal('matchMedia', (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));

  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );

  // `input-otp` syncs its selection on 0/10/50ms timers it never clears. Let
  // them fire before jsdom tears down `window`, or React throws
  // "window is not defined" as an unhandled error and fails the run.
  afterAll(() => new Promise((resolve) => setTimeout(resolve, 100)));
}
