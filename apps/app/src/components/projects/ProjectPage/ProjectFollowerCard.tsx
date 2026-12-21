import { useCanLinkToProfile } from '@/hooks/useCanLinkToProfile';
import { getPublicUrl } from '@/utils';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import { EntityType, type ProjectFollower } from '@op/api/encoders';
import { Badge } from '@op/sense/Badge';
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@op/sense/Item';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';

import { Link, useTranslations } from '@/lib/i18n';

/** One follower: avatar, name and one line about them, linked to their page. */
export const ProjectFollowerCard = ({
  follower,
  isViewer,
}: {
  follower: ProjectFollower;
  /** The follower is the person who views the page, so the card says "You". */
  isViewer: boolean;
}) => {
  const t = useTranslations('projects.page');
  const canLinkToProfile = useCanLinkToProfile();

  return (
    <Item
      variant="outline"
      className="h-full min-h-20 flex-nowrap gap-3 shadow-2xs"
      render={
        canLinkToProfile ? <Link href={getFollowerPath(follower)} /> : undefined
      }
    >
      <ItemMedia>
        <ProfileAvatar
          name={follower.name}
          {...getAvatarImageProps(getPublicUrl(follower.avatarImage?.name))}
          alt=""
          size="lg"
        />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-0">
        <ItemTitle className="w-full min-w-0">
          <span
            dir="auto"
            className="min-w-0 truncate ltr:text-left rtl:text-right"
          >
            {follower.name}
          </span>
          {isViewer ? (
            <Badge variant="accent">{t('followerViewerBadge')}</Badge>
          ) : null}
        </ItemTitle>
        {follower.bio ? (
          <ItemDescription
            dir="auto"
            className="line-clamp-1 text-sm ltr:text-left rtl:text-right"
          >
            {follower.bio}
          </ItemDescription>
        ) : null}
      </ItemContent>
    </Item>
  );
};

const getFollowerPath = (follower: ProjectFollower) =>
  follower.type === EntityType.INDIVIDUAL
    ? `/profile/${follower.slug}`
    : `/org/${follower.slug}`;
