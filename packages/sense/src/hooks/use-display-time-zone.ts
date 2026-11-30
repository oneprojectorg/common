import * as React from 'react';

import { DISPLAY_TIME_ZONE } from '../lib/formatting';

/**
 * `DISPLAY_TIME_ZONE` until mount, then the viewer's zone, so hydration matches
 * the server render.
 */
export function useDisplayTimeZone() {
  const [timeZone, setTimeZone] = React.useState(DISPLAY_TIME_ZONE);

  React.useEffect(() => {
    setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);

  return timeZone;
}
