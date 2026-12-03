// Export all analytics utilities
export * from './utils';

// The SMS events live on their own subpath (`@op/analytics/sms`): importing
// this index runs `PostHogClient()` at module load through ./utils, which
// a worker with no PostHog key cannot do.

// Export client for advanced usage
export { default as PostHogClient } from './client';
