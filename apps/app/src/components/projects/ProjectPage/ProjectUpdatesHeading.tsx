import { Header2 } from '@op/sense/Header';

import { useTranslations } from '@/lib/i18n';

/** The heading of the Updates column, with the number of updates at its end once there is one. */
export const ProjectUpdatesHeading = ({
  id,
  updateCount,
}: {
  /** The id the section's `aria-labelledby` names. */
  id: string;
  /** The top-level updates the viewer can see. */
  updateCount: number;
}) => {
  const t = useTranslations('projects.page');

  return (
    <div className="flex items-baseline justify-between gap-4">
      <Header2 id={id} className="text-title font-normal">
        {t('updatesHeading')}
      </Header2>
      <p aria-live="polite" className="text-sm text-muted-foreground">
        {updateCount > 0 ? t('updateCount', { count: updateCount }) : null}
      </p>
    </div>
  );
};
