// Re-export of the canonical list in @op/core/locales.mjs (the dependency
// leaf services/db can also reach, so the users.locale column derives its
// union from the same list). Kept as this package's own entry so internal
// imports of '@op/common/locales.mjs' and apps/app/next.config.mjs are
// unchanged.
export { SUPPORTED_LOCALES } from '@op/core/locales.mjs';
