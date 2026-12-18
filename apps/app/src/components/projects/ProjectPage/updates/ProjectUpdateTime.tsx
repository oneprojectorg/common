import { useProjectDates } from '../../projectDates';

/** When an update, a reply or a timeline event happened, as "Today", "Yesterday" or "Dec 3". */
export const ProjectUpdateTime = ({
  date,
  className,
}: {
  /** An ISO 8601 date. */
  date: string;
  className?: string;
}) => {
  const { formatRelativeDate } = useProjectDates();

  return (
    <time dateTime={date} className={className}>
      {formatRelativeDate(date)}
    </time>
  );
};
