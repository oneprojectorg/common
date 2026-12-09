import { zodUrlRefine } from '@op/common/validation';

/** The address an admin typed, with `https://` added when it has no protocol, or null when it is not a usable URL. */
export function toHttpUrl(typed: string): string | null {
  const trimmed = typed.trim();
  if (trimmed === '') {
    return null;
  }
  const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return zodUrlRefine(url) ? url : null;
}
