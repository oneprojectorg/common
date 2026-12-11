/** The old overview's title: the process name stands in when there is no headline. */
export function getOverviewHeadline({
  headline,
  name,
  translation,
}: {
  headline?: string | null;
  name: string;
  translation: { overviewHeadline?: string; name?: string } | null;
}) {
  if (headline != null) {
    return translation?.overviewHeadline ?? headline;
  }
  return translation?.name ?? name;
}
