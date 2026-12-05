'use client';

import { type ReactNode, createContext, use } from 'react';

const PrintLayoutContext = createContext(false);

/** True inside content laid out only for print, where maps, embeds and engagement controls are left out. */
export const useIsPrintLayout = () => use(PrintLayoutContext);

export const PrintLayoutProvider = ({ children }: { children: ReactNode }) => (
  <PrintLayoutContext value>{children}</PrintLayoutContext>
);
