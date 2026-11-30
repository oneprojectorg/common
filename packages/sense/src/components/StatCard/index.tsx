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
 * `StatCard`s in thirds: one column on a phone, three to a row from `sm` up.
 * A card is a third of the row however many there are, so a group of one or
 * two keeps the size of a group of three, centred in the row.
 */
function StatCardGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        // Six columns with each card across two: a third each, and a short
        // row can start a column or two in to sit in the middle.
        'grid gap-4 sm:grid-cols-6 sm:*:col-span-2',
        'sm:[&>:first-child:nth-last-child(2)]:col-start-2',
        'sm:[&>:only-child]:col-start-3',
        className,
      )}
      {...props}
    />
  );
}

export { StatCard, StatCardDetail, StatCardGroup };
