// Single source of truth for the platform-supported locales. @op/core is the
// dependency leaf both @op/db (the users.locale column) and @op/common (the
// translation services) can reach, and build-time consumers like
// `apps/app/next.config.mjs` that cannot read TS import this file directly.
// Lives at the package root rather than under `src/` so it cannot shadow
// `./locales` lookups inside the package.

/** @type {readonly ['en', 'es', 'fr', 'pt', 'bn', 'so', 'ar', 'hu']} */
export const SUPPORTED_LOCALES = [
  'en',
  'es',
  'fr',
  'pt',
  'bn',
  'so',
  'ar',
  'hu',
];
