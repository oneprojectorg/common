import type { ReactNode } from 'react';

/**
 * The frame of the bar fixed to the bottom of the ballot: the submit bar, or
 * the register bar that stands in for it. The bar's height changes when it
 * wraps, so a floating control above it rides on it instead of keeping its
 * own offset from the screen edge.
 */
export const BallotBottomBar = ({
  aboveBar,
  children,
}: {
  /** A floating control that must stay clear of the bar, such as the mobile view switch. */
  aboveBar?: ReactNode;
  children: ReactNode;
}) => (
  <div className="fixed inset-x-0 bottom-0 z-50 [&>[data-slot=mobile-view-switch]]:static [&>[data-slot=mobile-view-switch]]:pb-4">
    {aboveBar}
    {children}
  </div>
);
