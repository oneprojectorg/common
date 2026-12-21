import { inject } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Base URL of the Hocuspocus service that `globalSetup.ts` started. */
    hocuspocusInternalUrl: string;
  }
}

/**
 * Points `flushDocuments` in this worker at the Hocuspocus service of this
 * test run. Call it from a `setupFiles` entry of an integration project.
 */
export function pointFlushAtTestHocuspocus(): void {
  process.env.HOCUSPOCUS_INTERNAL_URL = inject('hocuspocusInternalUrl');
}
