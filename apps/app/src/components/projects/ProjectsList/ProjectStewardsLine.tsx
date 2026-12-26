import { getPublicUrl } from '@/utils';
import type { Project } from '@op/api/encoders';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { useLocale } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

/**
 * The organizations that steward a project, with the avatar of the first one.
 * Renders nothing for an empty list.
 */
export const ProjectStewardsLine = ({
  stewards,
}: {
  stewards: Project['stewards'];
}) => {
  const t = useTranslations('projects.list');
  const locale = useLocale();
  const [firstSteward] = stewards;

  if (!firstSteward) {
    return null;
  }

  const nameParts = new Intl.ListFormat(locale, {
    style: 'long',
    type: 'conjunction',
  }).formatToParts(stewards.map((steward) => steward.name));

  return (
    <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
      <ProfileAvatar
        name={firstSteward.name}
        src={getPublicUrl(firstSteward.avatarImage?.name)}
        alt=""
        size="sm"
        className="shrink-0"
      />
      <span className="min-w-0 truncate">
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
    </p>
  );
};
