import type { ComponentProps, ReactNode } from 'react';

import { cn } from '../../lib/utils';
import { Card } from '../ui/card';

interface StatCardProps extends Omit<ComponentProps<typeof Card>, 'children'> {
  /** What the figure counts, in small type above it. */
  label: ReactNode;
  /** The figure. Wrap what qualifies it — "of 12" — in `StatCardDetail`. */
  children: ReactNode;
}

/**
 * One figure and its label on a card: turnout, a total, a date. Lay several
 * out with `StatCardGroup`. For a figure that moves on its own, put
 * `aria-live="polite"` on the group.
 */
function StatCard({ label, children, className, ...props }: StatCardProps) {
  return (
    <Card className={cn('gap-1 px-4', className)} {...props}>
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="font-serif text-headline tabular-nums">{children}</span>
    </Card>
  );
}

/** Small muted type beside the figure: what it is out of, or its unit. */
function StatCardDetail({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      className={cn('font-sans text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

/**
 * Equal-width `StatCard`s: one column on a phone, one row from `sm` up however
 * many there are.
 */
function StatCardGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('grid auto-cols-fr gap-4 sm:grid-flow-col', className)}
      {...props}
    />
  );
}

export { StatCard, StatCardDetail, StatCardGroup };
