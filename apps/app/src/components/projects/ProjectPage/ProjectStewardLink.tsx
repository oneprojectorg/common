import { getPublicUrl } from '@/utils';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import { getProfilePath } from '@/utils/getProfilePath';
import type { Project } from '@op/api/encoders';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { cn } from '@op/sense/lib/utils';
import type { ReactNode } from 'react';

import { Link } from '@/lib/i18n';

/** An organization that stewards a project, as `projects.get` returns it. */
export type ProjectSteward = Pick<
  Project['stewards'][number],
  'id' | 'name' | 'slug' | 'bio' | 'avatarImage'
>;

/** A link to the profile page of a steward organization, or of a person when `type` says so. */
export const ProjectStewardLink = ({
  steward,
  className,
  dir,
  children,
}: {
  steward: Pick<ProjectSteward, 'slug'> & { type?: string };
  className?: string;
  /** Set `auto` when the link itself holds and truncates the name. */
  dir?: 'auto';
  children: ReactNode;
}) => (
  <Link
    href={getProfilePath({ type: steward.type ?? 'org', slug: steward.slug })}
    dir={dir}
    className={cn('text-current hover:underline', className)}
  >
    {children}
  </Link>
);

/** The avatar of a steward organization. Decorative: its name is shown next to it. */
export const ProjectStewardAvatar = ({
  steward,
  size,
}: {
  steward: ProjectSteward;
  size: 'sm' | 'default' | 'lg';
}) => (
  <ProfileAvatar
    name={steward.name}
    {...getAvatarImageProps(getPublicUrl(steward.avatarImage?.name))}
    alt=""
    size={size}
  />
);
