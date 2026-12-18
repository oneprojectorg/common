import type { ReactNode } from 'react';

import { ProjectUpdateTime } from './ProjectUpdateTime';

/**
 * A timeline row for an event that is not a post, for example "Project created".
 * On a narrow screen the time moves under the sentence.
 */
export const ProjectTimelineSystemRow = ({
  icon,
  children,
  dateTime,
}: {
  /** A decorative icon, sized by the caller. */
  icon: ReactNode;
  /** What happened. */
  children: ReactNode;
  /** When it happened, as an ISO 8601 date. */
  dateTime: string;
}) => (
  <div className="flex flex-wrap items-start gap-x-4 py-3 text-base">
    <span
      aria-hidden
      className="flex h-6 w-8 shrink-0 items-center justify-center text-muted-foreground"
    >
      {icon}
    </span>
    <p className="min-w-0 flex-1">{children}</p>
    <ProjectUpdateTime
      date={dateTime}
      className="shrink-0 basis-full ps-12 text-start text-sm whitespace-nowrap text-muted-foreground sm:basis-auto sm:ps-0 sm:text-end sm:text-base"
    />
  </div>
);
