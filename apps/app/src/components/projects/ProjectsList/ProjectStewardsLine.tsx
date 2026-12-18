import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { useLocale } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

type ProjectSteward = {
  id: string;
  name: string;
  avatarUrl?: string;
};

/** The organizations that steward a project. Renders nothing for an empty list. */
export const ProjectStewardsLine = ({
  stewards,
}: {
  stewards: ProjectSteward[];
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
    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
      <ProfileAvatar
        name={firstSteward.name}
        src={firstSteward.avatarUrl}
        alt=""
        size="sm"
      />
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
    </p>
  );
};
