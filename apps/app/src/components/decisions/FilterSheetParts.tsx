import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@op/sense/Accordion';
import { cn } from '@op/sense/lib/utils';
import type { ReactNode } from 'react';

export const FilterSection = ({
  value,
  title,
  children,
}: {
  value: string;
  title: ReactNode;
  children: ReactNode;
}) => (
  <AccordionItem value={value} className="px-6">
    <AccordionTrigger className="text-label hover:no-underline">
      {title}
    </AccordionTrigger>
    <AccordionContent className="pb-4">{children}</AccordionContent>
  </AccordionItem>
);

export const FilterOption = ({
  control,
  label,
  count,
  formatCount,
}: {
  control: ReactNode;
  label: ReactNode;
  count?: number | null;
  /** Screen reader text for `count`, for example "3 proposals". */
  formatCount: (count: number) => string;
}) => {
  const hasCount = count !== undefined && count !== null;

  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-2 hover:bg-muted">
      {control}
      <span className="min-w-0">{label}</span>
      {hasCount && (
        <>
          <span
            aria-hidden
            className={cn(
              'ms-auto tabular-nums',
              count === 0 && 'text-muted-foreground',
            )}
          >
            {count}
          </span>
          <span className="sr-only">{`, ${formatCount(count)}`}</span>
        </>
      )}
    </label>
  );
};
