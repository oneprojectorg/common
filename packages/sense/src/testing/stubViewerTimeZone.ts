import { vi } from 'vitest';

export function stubViewerTimeZone(timeZone: string) {
  vi.stubEnv('TZ', timeZone);
  const resolved = Intl.DateTimeFormat().resolvedOptions();
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    ...resolved,
    timeZone,
  });
}
