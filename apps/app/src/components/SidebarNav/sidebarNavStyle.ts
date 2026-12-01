import type { CSSProperties } from 'react';

/** The app nav's width, set on the `SidebarProvider` of every frame that renders `SidebarNav`. */
export const SIDEBAR_NAV_STYLE: CSSProperties & { '--sidebar-width': string } =
  { '--sidebar-width': '19rem' };
