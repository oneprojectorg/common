'use client';

import { Header1 } from '@op/sense/Header';
import { cn } from '@op/sense/lib/utils';

export const STEP_HEADING_ID = 'create-process-step-heading';

export function StepHeading({
  title,
  description,
  size = 'headline',
  align = 'center',
  className,
}: {
  title: string;
  description?: string;
  size?: 'display' | 'headline';
  /** Text alignment of the heading and description. Omit to centre them. */
  align?: 'center' | 'start';
  className?: string;
}) {
  return (
    <div
      className={cn(
        align === 'center' ? 'text-center' : 'text-start',
        className,
      )}
    >
      <Header1
        id={STEP_HEADING_ID}
        tabIndex={-1}
        className={cn(
          'outline-none',
          align === 'center' ? 'text-balance' : 'text-pretty',
          size === 'headline' && 'text-headline',
        )}
      >
        {title}
      </Header1>
      {description ? (
        <p
          className={cn(
            'mt-2 text-base text-muted-foreground',
            align === 'center' ? 'mx-auto max-w-md' : 'text-pretty',
          )}
        >
          {description}
        </p>
      ) : null}
    </div>
  );
}
