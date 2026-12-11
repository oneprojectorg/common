'use client';

import { useRender } from '@base-ui/react/use-render';
import type { ReactElement, ReactNode } from 'react';
import { LuArrowRight, LuCheck, LuPlay } from 'react-icons/lu';

import { formatDateRange } from '../../lib/formatting';
import { cn } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

type PhaseCardState = 'completed' | 'current' | 'upcoming' | 'skipped';

interface PhaseCardProps {
  name: string;
  startDate?: string;
  endDate?: string;
  locale?: string;
  /** Zone the dates are shown in. Defaults to UTC, the zone phase days are saved in. */
  timeZone?: string;
  state: PhaseCardState;
  className?: string;
  /** Show the "Now open!" tag (current card accepting proposals). */
  isNowOpen?: boolean;
  nowOpenLabel?: string;
  /** Render the Start button (upcoming card the viewer can advance into). */
  isAdvanceable?: boolean;
  advanceLabel?: string;
  onAdvance?: () => void;
  /** Destination for the current card — the whole row links here. */
  href?: string;
  /**
   * The link to this phase's editor, as the element to render, e.g. the app's
   * `<Link href={editorHref} />`. When set, the card takes the editing
   * treatment: the whole card is that link, or it carries a Setup link when
   * `needsSetup`.
   */
  editLink?: ReactElement;
  /**
   * The phase is missing what it needs to run. With `editLink`, the card shows
   * a Set up link, except on the current phase, which always links to its
   * editor from the whole card.
   */
  needsSetup?: boolean;
  setupLabel?: string;
  /**
   * Accessible name of the Set up link. Starts with the visible `setupLabel`
   * and names the phase, in the word order of the locale, e.g. "Set up Voting".
   * Defaults to `setupLabel` followed by `name`.
   */
  setupAriaLabel?: string;
  /** Shown in place of the dates on an editing card whose phase has none yet. */
  noDatesLabel?: string;
  /**
   * The first phase that needs setup: its card takes a tint and its Set up
   * link the primary style.
   */
  isLead?: boolean;
  /** Shown above the name on an upcoming card, and beside the name on a skipped card. */
  badge?: ReactNode;
  /** Shown in place of the dates on a resting upcoming or skipped card. */
  caption?: string;
}

interface ReadOnlyPhaseCardProps {
  name: string;
  /** Shown above the name. */
  badge?: ReactNode;
  /** Shown below the name. */
  caption?: string;
  /** Shown at the end of the card, e.g. a button. Omit for none. */
  action?: ReactNode;
  className?: string;
}

type EditingPhaseCardProps = PhaseCardProps & { editLink: ReactElement };

type PhaseContentProps = Pick<
  PhaseCardProps,
  'name' | 'startDate' | 'endDate' | 'locale' | 'timeZone' | 'className'
>;

/**
 * One phase row in a phase timeline. Renders a `div`, or the `editLink`
 * element for a ready card in the editing treatment; the consumer owns the
 * `<ol>`, each `<li>`, and the state derivation.
 *
 * Two treatments share one set of props. The resting treatment (the decision
 * Overview and the process admin rail) follows `state`. The editing treatment,
 * chosen by passing `editLink`, links to the phase's editor.
 */
function PhaseCard(props: PhaseCardProps) {
  const { editLink } = props;
  if (editLink) {
    return props.needsSetup && props.state !== 'current' ? (
      <SetupPhaseCard {...props} editLink={editLink} />
    ) : (
      <EditablePhaseCard {...props} editLink={editLink} />
    );
  }

  switch (props.state) {
    case 'completed':
      return <CompletedPhaseCard {...props} />;
    case 'current':
      return <CurrentPhaseCard {...props} />;
    case 'upcoming':
      return props.isAdvanceable ? (
        <AdvanceablePhaseCard {...props} />
      ) : (
        <UpcomingPhaseCard {...props} />
      );
    case 'skipped':
      return <SkippedPhaseCard {...props} />;
  }
}

function CompletedPhaseCard({
  name,
  startDate,
  endDate,
  locale,
  timeZone,
  className,
}: PhaseContentProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-1 border-s border-success/30 p-4',
        className,
      )}
    >
      <div className="flex items-center gap-2">
        <PhaseName name={name} />
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-success-muted text-success">
          <LuCheck className="size-3.5" aria-hidden />
        </span>
      </div>
      <PhaseDates
        startDate={startDate}
        endDate={endDate}
        locale={locale}
        timeZone={timeZone}
        className="text-muted-foreground"
      />
    </div>
  );
}

/** The navigation arrow reveals on hover and focus, per the Figma master. */
function CurrentPhaseCard({
  name,
  startDate,
  endDate,
  locale,
  timeZone,
  className,
  isNowOpen,
  nowOpenLabel = 'Now open!',
  href,
}: PhaseContentProps &
  Pick<PhaseCardProps, 'isNowOpen' | 'nowOpenLabel' | 'href'>) {
  return (
    <a
      href={href}
      data-slot="phase-card-current"
      className={cn(
        'group flex items-center justify-between gap-4 rounded-lg bg-accent p-4 text-accent-foreground transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none',
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-2">
        {isNowOpen ? (
          <Badge className="w-fit bg-primary text-background">
            {nowOpenLabel}
          </Badge>
        ) : null}
        <div className="flex min-w-0 flex-col">
          <PhaseName name={name} />
          <PhaseDates
            startDate={startDate}
            endDate={endDate}
            locale={locale}
            timeZone={timeZone}
          />
        </div>
      </div>
      <span
        aria-hidden
        data-slot="phase-card-arrow"
        className="flex size-8 shrink-0 items-center justify-center rounded-md opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
      >
        <LuArrowRight className="size-4 rtl:-scale-x-100" />
      </span>
    </a>
  );
}

function AdvanceablePhaseCard({
  name,
  startDate,
  endDate,
  locale,
  timeZone,
  className,
  advanceLabel = 'Start',
  onAdvance,
}: PhaseContentProps & Pick<PhaseCardProps, 'advanceLabel' | 'onAdvance'>) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-4 rounded-lg bg-muted p-4',
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <PhaseName name={name} />
        <PhaseDates
          startDate={startDate}
          endDate={endDate}
          locale={locale}
          timeZone={timeZone}
          className="text-muted-foreground"
        />
      </div>
      <Button
        variant="outline"
        onClick={onAdvance}
        className="shrink-0 animate-in duration-300 fade-in-0"
      >
        <LuPlay className="size-4 rtl:-scale-x-100" aria-hidden />
        {advanceLabel}
      </Button>
    </div>
  );
}

function UpcomingPhaseCard({
  name,
  startDate,
  endDate,
  locale,
  timeZone,
  className,
  badge,
  caption,
}: PhaseContentProps & Pick<PhaseCardProps, 'badge' | 'caption'>) {
  return (
    <div className={cn('flex flex-col gap-1 border-s p-4', className)}>
      {badge ? <div className="mb-1 flex">{badge}</div> : null}
      <PhaseName name={name} />
      {caption ? (
        <PhaseCaption caption={caption} />
      ) : (
        <PhaseDates
          startDate={startDate}
          endDate={endDate}
          locale={locale}
          timeZone={timeZone}
          className="text-muted-foreground"
        />
      )}
    </div>
  );
}

function SkippedPhaseCard({
  name,
  className,
  badge,
  caption,
}: Pick<PhaseCardProps, 'name' | 'className' | 'badge' | 'caption'>) {
  return (
    <div
      data-slot="phase-card-skipped"
      className={cn('flex flex-col gap-1 border-s p-4', className)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <PhaseName name={name} className="text-muted-foreground" />
        {badge}
      </div>
      {caption ? <PhaseCaption caption={caption} /> : null}
    </div>
  );
}

const editingCardClassName =
  'flex items-center justify-between gap-4 rounded-lg p-4 ring-1 ring-border ring-inset';

function EditablePhaseCard({
  name,
  startDate,
  endDate,
  locale,
  timeZone,
  className,
  isNowOpen,
  nowOpenLabel = 'Now open!',
  editLink,
  noDatesLabel,
}: EditingPhaseCardProps) {
  return useRender({
    render: editLink,
    defaultTagName: 'a',
    props: {
      'data-slot': 'phase-card-editable',
      className: cn(
        editingCardClassName,
        'transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none',
        className,
      ),
      children: (
        <>
          <div className="flex min-w-0 flex-col gap-2">
            {isNowOpen ? <Badge variant="outline">{nowOpenLabel}</Badge> : null}
            <div className="flex min-w-0 flex-col">
              <PhaseName name={name} />
              <EditingPhaseDates
                startDate={startDate}
                endDate={endDate}
                locale={locale}
                timeZone={timeZone}
                noDatesLabel={noDatesLabel}
              />
            </div>
          </div>
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center"
          >
            <LuArrowRight className="size-4 rtl:-scale-x-100" />
          </span>
        </>
      ),
    },
  });
}

function SetupPhaseCard({
  name,
  startDate,
  endDate,
  locale,
  timeZone,
  className,
  editLink,
  setupLabel = 'Set up',
  setupAriaLabel = `${setupLabel} ${name}`,
  noDatesLabel,
  isLead,
}: EditingPhaseCardProps) {
  return (
    <div
      data-slot="phase-card-setup"
      className={cn(editingCardClassName, isLead && 'bg-accent', className)}
    >
      <div className="flex min-w-0 flex-col">
        <PhaseName name={name} />
        <EditingPhaseDates
          startDate={startDate}
          endDate={endDate}
          locale={locale}
          timeZone={timeZone}
          noDatesLabel={noDatesLabel}
        />
      </div>
      <Button
        size="sm"
        variant={isLead ? 'default' : 'outline'}
        nativeButton={false}
        role={undefined}
        render={editLink}
        aria-label={setupAriaLabel}
        className="shrink-0"
      >
        {setupLabel}
      </Button>
    </div>
  );
}

function PhaseDates({
  startDate,
  endDate,
  locale,
  timeZone,
  className,
}: {
  startDate?: string;
  endDate?: string;
  locale?: string;
  timeZone?: string;
  className?: string;
}) {
  if (!startDate && !endDate) {
    return null;
  }

  return (
    <span className={cn('text-sm', className)}>
      {formatDateRange(startDate, endDate, locale, timeZone)}
    </span>
  );
}

/** An editing card's dates, or `noDatesLabel` while the phase has none. */
function EditingPhaseDates({
  startDate,
  endDate,
  locale,
  timeZone,
  noDatesLabel,
}: Pick<
  PhaseCardProps,
  'startDate' | 'endDate' | 'locale' | 'timeZone' | 'noDatesLabel'
>) {
  const hasDates = Boolean(startDate || endDate);

  return (
    <span className="min-h-5 text-sm text-muted-foreground">
      {hasDates
        ? formatDateRange(startDate, endDate, locale, timeZone)
        : noDatesLabel}
    </span>
  );
}

function PhaseCaption({ caption }: { caption: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      <bdi>{caption}</bdi>
    </p>
  );
}

function PhaseName({ name, className }: { name: string; className?: string }) {
  return (
    <p className={cn('min-w-0 font-serif text-title wrap-anywhere', className)}>
      <bdi>{name}</bdi>
    </p>
  );
}

/**
 * A card in the editing treatment for a phase that has no editor: it does not
 * link anywhere, has no dates and no Setup link. Sits in the same `<li>` rail
 * as `PhaseCard` cards with `editLink`.
 */
function ReadOnlyPhaseCard({
  name,
  badge,
  caption,
  action,
  className,
}: ReadOnlyPhaseCardProps) {
  return (
    <div
      data-slot="phase-card-read-only"
      className={cn(editingCardClassName, className)}
    >
      <div className="flex min-w-0 flex-col">
        {badge ? <div className="mb-2 flex">{badge}</div> : null}
        <PhaseName name={name} />
        {caption ? (
          <p className="min-h-5 text-sm text-muted-foreground">
            <bdi>{caption}</bdi>
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export {
  PhaseCard,
  ReadOnlyPhaseCard,
  type PhaseCardProps,
  type PhaseCardState,
};
