import { Button } from '@op/sense/Button';
import { Card, CardContent } from '@op/sense/Card';
import { Header2, Header3 } from '@op/sense/Header';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, type Ref, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PendingIcon } from './PendingIcon';
import { PendingStatus } from './PendingStatus';

/** One titled section of the project page's side column. */
export const ProjectSideSection = ({
  title,
  action,
  children,
}: {
  title: string;
  /** Shown at the end of the title row, for example an edit link. Omit for none. */
  action?: ReactNode;
  children: ReactNode;
}) => {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <Header2 id={headingId} className="text-title font-normal">
          {title}
        </Header2>
        {action}
      </div>
      {children}
    </section>
  );
};

/** A labelled group inside a side section card. */
export const ProjectSideGroup = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <div className="flex flex-col gap-2">
    <Header3 className="font-sans text-base font-strong">{label}</Header3>
    {children}
  </div>
);

/** The card of a side section: 24px padding and 24px between groups. */
export const ProjectSideCard = ({ children }: { children: ReactNode }) => (
  <Card className="gap-6 py-6">
    <CardContent className="flex flex-col gap-6 px-6">{children}</CardContent>
  </Card>
);

/**
 * A side section card that is a list of rows, such as History or Stewards:
 * each row 16px top and bottom, with a hairline between rows.
 */
export const ProjectSideRowsCard = ({ children }: { children: ReactNode }) => (
  <Card className="gap-0 py-0">
    <CardContent className="px-6">
      <ul className="flex flex-col">{children}</ul>
    </CardContent>
  </Card>
);

/** One row of a `ProjectSideRowsCard`. */
export const ProjectSideRow = ({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) => (
  <li className={cn('border-t py-4 first:border-t-0', className)}>
    {children}
  </li>
);

/** The link-style action at the end of a side section title row. */
export const ProjectSideAction = ({
  icon,
  label,
  isPending = false,
  onClick,
  ref,
}: {
  icon: ReactNode;
  label: string;
  /** Shows a spinner, announces "Saving" and blocks the press. Focus stays. */
  isPending?: boolean;
  onClick: () => void;
  ref?: Ref<HTMLButtonElement>;
}) => {
  const t = useTranslations('projects.edit');

  return (
    <>
      <Button
        ref={ref}
        variant="link"
        size="inline"
        className="gap-1.5"
        aria-busy={isPending || undefined}
        onClick={() => {
          if (!isPending) {
            onClick();
          }
        }}
      >
        <PendingIcon isPending={isPending}>{icon}</PendingIcon>
        {label}
      </Button>
      <PendingStatus isPending={isPending} label={t('savingStatus')} />
    </>
  );
};
