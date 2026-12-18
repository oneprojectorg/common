import { Badge } from '@op/sense/Badge';
import { LuGlobe, LuLock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/**
 * Who can see the project. Static: projects have no visibility setting yet,
 * so the page passes `public`.
 */
export const ProjectVisibilityTag = ({
  visibility,
}: {
  visibility: 'public' | 'private';
}) => {
  const t = useTranslations('projects.page');

  return (
    <Badge variant="outline" size="md">
      {visibility === 'public' ? (
        <>
          <LuGlobe aria-hidden data-icon="inline-start" />
          {t('visibilityPublic')}
        </>
      ) : (
        <>
          <LuLock aria-hidden data-icon="inline-start" />
          {t('visibilityPrivate')}
        </>
      )}
    </Badge>
  );
};
