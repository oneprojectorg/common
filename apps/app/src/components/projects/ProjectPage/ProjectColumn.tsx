import { cn } from '@op/sense/lib/utils';
import type { ReactNode } from 'react';

/** The 1040px column the project hero, tabs and body share, with a 24px gutter. */
export const ProjectColumn = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <div className={cn('mx-auto w-full max-w-272 px-6', className)}>
    {children}
  </div>
);
