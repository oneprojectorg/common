import type { ReactNode } from 'react';

import { cn } from '../../lib/utils';

/**
 * Semantic colour of the dot. `primary` marks an active state; `subtle` uses
 * the input border colour, for a state that has not started.
 */
export type StatusDotIntent =
  | 'success'
  | 'danger'
  | 'warning'
  | 'neutral'
  | 'primary'
  | 'subtle';

/** A colour the user picks, such as a phase colour. */
export type StatusDotSwatch =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'blue'
  | 'purple'
  | 'gray';

/** `solid` fills the dot. `hollow` draws a 2px ring on the background. */
export type StatusDotAppearance = 'solid' | 'hollow';

/** `sm` 8px, `md` 12px, `lg` 14px. */
export type StatusDotSize = 'sm' | 'md' | 'lg';

interface StatusDotProps {
  /** Semantic color of the dot. */
  intent?: StatusDotIntent;
  /** A picked color. When set, it replaces `intent`. */
  swatch?: StatusDotSwatch;
  /** Fill the dot, or draw only its ring. */
  appearance?: StatusDotAppearance;
  /** `md` suits a label set larger than body text, such as a group heading. */
  size?: StatusDotSize;
  /** Additional classes applied to the flex container. */
  className?: string;
  /** Inline label to the right of the dot — carries the status's meaning. */
  children: ReactNode;
}

interface DotColor {
  solid: string;
  hollow: string;
}

const DOT_COLOR_BY_INTENT: Record<StatusDotIntent, DotColor> = {
  success: { solid: 'bg-success', hollow: 'ring-success' },
  danger: { solid: 'bg-destructive', hollow: 'ring-destructive' },
  warning: { solid: 'bg-warning', hollow: 'ring-warning' },
  neutral: { solid: 'bg-muted-foreground', hollow: 'ring-muted-foreground' },
  primary: { solid: 'bg-primary', hollow: 'ring-primary' },
  subtle: { solid: 'bg-input', hollow: 'ring-input' },
};

// Yellow and blue have no semantic token: the nearest steps of the raw
// palette stand in for them. Purple-500 is an exact match.
const DOT_COLOR_BY_SWATCH: Record<StatusDotSwatch, DotColor> = {
  red: DOT_COLOR_BY_INTENT.danger,
  orange: DOT_COLOR_BY_INTENT.warning,
  yellow: { solid: 'bg-yellow-600', hollow: 'ring-yellow-600' },
  green: DOT_COLOR_BY_INTENT.success,
  teal: DOT_COLOR_BY_INTENT.primary,
  blue: { solid: 'bg-blue-400', hollow: 'ring-blue-400' },
  purple: { solid: 'bg-purple-500', hollow: 'ring-purple-500' },
  gray: DOT_COLOR_BY_INTENT.neutral,
};

const DOT_SIZE: Record<StatusDotSize, string> = {
  sm: 'size-2',
  md: 'size-3',
  lg: 'size-3.5',
};

function StatusDot({
  intent = 'neutral',
  swatch,
  appearance = 'solid',
  size = 'sm',
  className,
  children,
}: StatusDotProps) {
  const color = swatch
    ? DOT_COLOR_BY_SWATCH[swatch]
    : DOT_COLOR_BY_INTENT[intent];

  return (
    // A span, so a status can sit inside a heading or a link.
    <span className={cn('flex items-center gap-1.5', className)}>
      <span
        className={cn(
          'shrink-0 rounded-full',
          DOT_SIZE[size],
          appearance === 'hollow'
            ? cn('bg-background ring-2 ring-inset', color.hollow)
            : color.solid,
        )}
        aria-hidden
      />
      {children}
    </span>
  );
}

export { StatusDot, type StatusDotProps };
