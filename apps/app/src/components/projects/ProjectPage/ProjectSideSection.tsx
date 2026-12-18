import { Button } from '@op/sense/Button';
import { Header2, Header3 } from '@op/sense/Header';
import { type ReactNode, useId } from 'react';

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
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <Header2 id={headingId} className="font-sans text-base font-strong">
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
  <div className="flex flex-col gap-1">
    <Header3 className="font-sans text-sm font-normal text-muted-foreground">
      {label}
    </Header3>
    {children}
  </div>
);

/** The link-style action at the end of a side section title row. */
export const ProjectSideAction = ({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) => (
  <Button variant="link" size="sm" className="h-auto px-0" onClick={onClick}>
    {icon}
    {label}
  </Button>
);
