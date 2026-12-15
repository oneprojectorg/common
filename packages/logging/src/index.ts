// Server-side logger
export { logger, Logger } from './lib/logger';
export type { LogLevel, LogData } from './lib/logger';

// Per-request log context (PostHog person linking)
export {
  withLogContext,
  setLogDistinctId,
  setLogSessionId,
} from './lib/logContext';

// PostHog distinct-id extraction (cookie fallback for person linking)
export {
  getPosthogCookieName,
  parsePosthogDistinctId,
  getPosthogDistinctIdFromCookieHeader,
} from './lib/posthogIdentity';

// Trace context propagation across async boundaries
export {
  extractTraceContext,
  injectTraceContext,
  markSpanFailed,
  withSpan,
} from './lib/traceContext';
export type { TraceCarrier } from './lib/traceContext';

// OpenTelemetry metrics
export { metrics } from '@opentelemetry/api';
export type { Counter } from '@opentelemetry/api';

// Middleware utilities
export { transformMiddlewareRequest } from './lib/middleware';
