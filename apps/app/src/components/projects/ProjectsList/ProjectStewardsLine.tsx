import { getPublicUrl } from '@/utils';
import type { Project } from '@op/api/encoders';
import { FacePile } from '@op/sense/FacePile';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { useLocale } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

const MAX_STEWARD_AVATARS = 3;

/** The organizations that steward a project. Renders nothing for an empty list. */
export const ProjectStewardsLine = ({
  stewards,
}: {
  stewards: Project['stewards'];
}) => {
  const t = useTranslations('projects.list');
  const locale = useLocale();

  if (stewards.length === 0) {
    return null;
  }

  const nameParts = new Intl.ListFormat(locale, {
    style: 'long',
    type: 'conjunction',
  }).formatToParts(stewards.map((steward) => steward.name));

  return (
    <FacePile
      className="w-auto flex-nowrap justify-start text-sm text-muted-foreground"
      items={stewards.slice(0, MAX_STEWARD_AVATARS).map((steward) => (
        <ProfileAvatar
          key={steward.id}
          name={steward.name}
          src={getPublicUrl(steward.avatarImage?.name)}
          alt=""
          size="sm"
        />
      ))}
    >
      <span>
        {t.rich('stewardedBy', {
          names: () =>
            nameParts.map((part, index) =>
              part.type === 'element' ? (
                <bdi key={index}>{part.value}</bdi>
              ) : (
                part.value
              ),
            ),
        })}
      </span>
    </FacePile>
  );
};
