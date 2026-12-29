import { EntityType } from '@op/api/encoders';

/** The page of a profile: an individual's profile page, or an organization's. */
export const getProfilePath = ({
  type,
  slug,
}: {
  type: string;
  slug: string;
}): string =>
  type === EntityType.INDIVIDUAL ? `/profile/${slug}` : `/org/${slug}`;
