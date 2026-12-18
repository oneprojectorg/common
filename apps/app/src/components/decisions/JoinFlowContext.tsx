'use client';

import { type ReactNode, createContext, useContext } from 'react';

const JoinFlowContext = createContext(false);

export const JoinFlowProvider = ({
  available,
  children,
}: {
  available: boolean;
  children: ReactNode;
}) => (
  <JoinFlowContext.Provider value={available}>
    {children}
  </JoinFlowContext.Provider>
);

export const useJoinFlowAvailable = (): boolean => useContext(JoinFlowContext);
