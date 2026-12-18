import type { ReactNode } from 'react';

/** A timeline row for an event that is not a post, for example "Project created". */
export const ProjectTimelineSystemRow = ({
  icon,
  children,
  date,
  dateTime,
}: {
  /** A decorative icon, sized by the caller. */
  icon: ReactNode;
  /** What happened. */
  children: ReactNode;
  /** When it happened, formatted for the reader's locale. */
  date: string;
  /** When it happened, as an ISO 8601 date. */
  dateTime: string;
}) => (
  <div className="flex items-center gap-2 py-5 text-sm">
    <span
      aria-hidden
      className="flex size-10 shrink-0 items-center justify-center text-muted-foreground"
    >
      {icon}
    </span>
    <p className="min-w-0 flex-1">{children}</p>
    <time dateTime={dateTime} className="shrink-0 text-muted-foreground">
      {date}
    </time>
  </div>
);
