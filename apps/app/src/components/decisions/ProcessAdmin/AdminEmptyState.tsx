import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@op/sense/Empty';
import type { ReactNode } from 'react';

/** The dashed placeholder an admin sees where participants would see nothing. */
export function AdminEmptyState({
  title,
  description,
  action,
  titleClassName,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  /** Override the serif `EmptyTitle`, e.g. inside a phase tab's form-like content. */
  titleClassName?: string;
}) {
  return (
    <Empty className="border border-dashed">
      <EmptyHeader>
        <EmptyTitle className={titleClassName}>{title}</EmptyTitle>
        {description ? (
          <EmptyDescription>{description}</EmptyDescription>
        ) : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}
