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
    <span className="inline-flex items-center gap-1.5">
      {visibility === 'public' ? (
        <>
          <LuGlobe aria-hidden className="size-4" />
          {t('visibilityPublic')}
        </>
      ) : (
        <>
          <LuLock aria-hidden className="size-4" />
          {t('visibilityPrivate')}
        </>
      )}
    </span>
  );
};
