import slugify from 'slugify';

// The one label → termUri rule; term creation and every lookup must share it.
// No database import, so test fixtures can use it without `server-only`.
export const categoryTermUri = (label: string): string =>
  slugify(label.trim(), { lower: true, strict: true, trim: true });
