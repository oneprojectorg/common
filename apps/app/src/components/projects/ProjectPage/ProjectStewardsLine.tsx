import { FacePile } from '@op/sense/FacePile';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { useLocale } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

interface ProjectStewardOrganization {
  id: string;
  name: string;
  avatarUrl?: string;
}

const MAX_FACES = 3;

/**
 * "Stewarded by ..." on the cover band. Static: no steward organization
 * exists yet. Renders nothing for an empty list.
 */
export const ProjectStewardsLine = ({
  stewards,
}: {
  stewards: Array<ProjectStewardOrganization>;
}) => {
  const t = useTranslations('projects.page');
  const locale = useLocale();

  if (stewards.length === 0) {
    return null;
  }

  const names = new Intl.ListFormat(locale, {
    style: 'long',
    type: 'conjunction',
  }).format(stewards.map((steward) => steward.name));

  return (
    <span className="flex items-center gap-2">
      <FacePile
        items={stewards.slice(0, MAX_FACES).map((steward) => (
          <ProfileAvatar
            key={steward.id}
            name={steward.name}
            src={steward.avatarUrl}
            alt={steward.name}
            size="sm"
          />
        ))}
      />
      <span>
        {t.rich('stewardedBy', {
          names,
          bdi: (chunks) => <bdi>{chunks}</bdi>,
        })}
      </span>
    </span>
  );
};
