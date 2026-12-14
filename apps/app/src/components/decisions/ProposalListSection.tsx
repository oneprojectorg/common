import { Header3 } from '@op/sense/Header';
import { cn } from '@op/sense/lib/utils';
import type { ReactNode } from 'react';

// Gap matches the tab bar's, so every tab's heading sits level with the rest.
export const ProposalListSection = ({
  heading,
  action,
  className,
  children,
}: {
  heading: ReactNode;
  /** A control at the end of the heading row. Omit for none. */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <div className={cn('flex flex-col gap-6 pb-12', className)}>
    <div className="flex flex-wrap items-center justify-between gap-4">
      <Header3>{heading}</Header3>
      {action}
    </div>
    {children}
  </div>
);
