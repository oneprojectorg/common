import { getPublicUrl } from '@/utils';
import type { Project } from '@op/api/encoders';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { useLocale } from 'next-intl';
import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

type ProjectStewards = Project['stewards'];

/**
 * "Stewarded by" and the organizations that steward a project, with the avatar
 * of the first one. Renders nothing for an empty list.
 */
export const ProjectStewardsLine = ({
  stewards,
}: {
  stewards: ProjectStewards;
}) => {
  const t = useTranslations('projects.list');

  return (
    <StewardsLineLayout stewards={stewards}>
      {t.rich('stewardedBy', {
        names: () => <StewardNames stewards={stewards} />,
      })}
    </StewardsLineLayout>
  );
};

/**
 * The names of the organizations that steward a project, with the avatar of
 * the first one. Renders nothing for an empty list.
 */
export const ProjectStewardNamesLine = ({
  stewards,
}: {
  stewards: ProjectStewards;
}) => (
  <StewardsLineLayout stewards={stewards}>
    <StewardNames stewards={stewards} />
  </StewardsLineLayout>
);

const StewardsLineLayout = ({
  stewards,
  children,
}: {
  stewards: ProjectStewards;
  children: ReactNode;
}) => {
  const [firstSteward] = stewards;

  if (!firstSteward) {
    return null;
  }

  return (
    <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
      <ProfileAvatar
        name={firstSteward.name}
        src={getPublicUrl(firstSteward.avatarImage?.name)}
        alt=""
        size="sm"
        className="shrink-0"
      />
      <span className="min-w-0 truncate">{children}</span>
    </p>
  );
};

const StewardNames = ({ stewards }: { stewards: ProjectStewards }) => {
  const locale = useLocale();
  const nameParts = new Intl.ListFormat(locale, {
    style: 'long',
    type: 'conjunction',
  }).formatToParts(stewards.map((steward) => steward.name));

  return nameParts.map((part, index) =>
    part.type === 'element' ? <bdi key={index}>{part.value}</bdi> : part.value,
  );
};
