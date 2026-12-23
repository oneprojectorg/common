'use client';

import { type ReactNode, createContext, use } from 'react';

const PrintLayoutContext = createContext(false);

export const useIsPrintLayout = () => use(PrintLayoutContext);

export const PrintLayoutProvider = ({ children }: { children: ReactNode }) => (
  <PrintLayoutContext value>{children}</PrintLayoutContext>
);
