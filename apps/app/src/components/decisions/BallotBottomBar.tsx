import type { ReactNode } from 'react';

// The bar's height changes when it wraps, so `aboveBar` rides on it rather
// than keeping its own offset from the screen edge.
export const BallotBottomBar = ({
  aboveBar,
  children,
}: {
  aboveBar?: ReactNode;
  children: ReactNode;
}) => (
  <div className="fixed inset-x-0 bottom-0 z-50 [&>[data-slot=mobile-view-switch]]:static [&>[data-slot=mobile-view-switch]]:pb-4">
    {aboveBar}
    {children}
  </div>
);
