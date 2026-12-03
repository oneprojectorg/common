// Hand-written declaration for locales.mjs, so TypeScript consumers in other
// packages (@op/db, @op/common) get the exact tuple type without allowJs.
// Keep it in step with locales.mjs when adding a locale.
export const SUPPORTED_LOCALES: readonly [
  'en',
  'es',
  'fr',
  'pt',
  'bn',
  'so',
  'ar',
  'hu',
];
