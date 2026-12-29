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

/** The classes that paint something in a dot's color. */
export interface StatusDotColorClasses {
  /** Background fill, as a solid dot. */
  fill: string;
  /** Border color, for a mark drawn as an outline. */
  border: string;
  /** Ring color, as a hollow dot. */
  ring: string;
}

const COLOR_BY_INTENT: Record<StatusDotIntent, StatusDotColorClasses> = {
  success: {
    fill: 'bg-success',
    border: 'border-success',
    ring: 'ring-success',
  },
  danger: {
    fill: 'bg-destructive',
    border: 'border-destructive',
    ring: 'ring-destructive',
  },
  warning: {
    fill: 'bg-warning',
    border: 'border-warning',
    ring: 'ring-warning',
  },
  neutral: {
    fill: 'bg-muted-foreground',
    border: 'border-muted-foreground',
    ring: 'ring-muted-foreground',
  },
  primary: {
    fill: 'bg-primary',
    border: 'border-primary',
    ring: 'ring-primary',
  },
  subtle: { fill: 'bg-input', border: 'border-input', ring: 'ring-input' },
};

// Yellow and blue have no semantic token: the nearest steps of the raw
// palette stand in for them. Purple-500 is an exact match.
const COLOR_BY_SWATCH: Record<StatusDotSwatch, StatusDotColorClasses> = {
  red: COLOR_BY_INTENT.danger,
  orange: COLOR_BY_INTENT.warning,
  yellow: {
    fill: 'bg-yellow-600',
    border: 'border-yellow-600',
    ring: 'ring-yellow-600',
  },
  green: COLOR_BY_INTENT.success,
  teal: COLOR_BY_INTENT.primary,
  blue: {
    fill: 'bg-blue-400',
    border: 'border-blue-400',
    ring: 'ring-blue-400',
  },
  purple: {
    fill: 'bg-purple-500',
    border: 'border-purple-500',
    ring: 'ring-purple-500',
  },
  gray: COLOR_BY_INTENT.neutral,
};

/**
 * The classes of a dot's color, for a mark that is not a StatusDot but must
 * match one, such as a step of a progress track. A swatch replaces the intent.
 */
function getStatusDotColorClasses({
  intent = 'neutral',
  swatch,
}: Pick<StatusDotProps, 'intent' | 'swatch'>): StatusDotColorClasses {
  return swatch ? COLOR_BY_SWATCH[swatch] : COLOR_BY_INTENT[intent];
}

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
  const color = getStatusDotColorClasses({ intent, swatch });

  return (
    // A span, so a status can sit inside a heading or a link.
    <span className={cn('flex items-center gap-1.5', className)}>
      <span
        className={cn(
          'shrink-0 rounded-full',
          DOT_SIZE[size],
          appearance === 'hollow'
            ? cn('bg-background ring-2 ring-inset', color.ring)
            : color.fill,
        )}
        aria-hidden
      />
      {children}
    </span>
  );
}

export { StatusDot, getStatusDotColorClasses, type StatusDotProps };
