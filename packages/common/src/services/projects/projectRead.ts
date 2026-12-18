import type { DbClient } from '@op/db/client';

export type ProjectLocation = {
  placeId: string;
  address: string | null;
  lat: number;
  lng: number;
};

export type ProjectHeaderImage = {
  id: string;
  name: string | null;
  metadata: unknown;
};

export type Project = {
  id: string;
  profileId: string;
  processInstanceId: string | null;
  name: string;
  slug: string;
  description: string | null;
  website: string | null;
  headerImage: ProjectHeaderImage | null;
  location: ProjectLocation | null;
  createdAt: string | null;
  updatedAt: string | null;
};

/** The project columns and relations that every project read returns. */
export const projectReadShape = {
  columns: {
    id: true,
    profileId: true,
    processInstanceId: true,
    createdAt: true,
    updatedAt: true,
  },
  with: {
    profile: {
      columns: {
        name: true,
        slug: true,
        bio: true,
        website: true,
      },
      with: {
        headerImage: {
          columns: { id: true, name: true, metadata: true },
        },
        locations: {
          columns: {},
          with: {
            location: {
              columns: { placeId: true, address: true, location: true },
            },
          },
          limit: 1,
        },
      },
    },
  },
} as const;

type ProjectWhere = { id: string } | { profile: { slug: string } };

const findProjectRow = ({ db, where }: { db: DbClient; where: ProjectWhere }) =>
  db.query.projects.findFirst({ ...projectReadShape, where });

type ProjectRow = NonNullable<Awaited<ReturnType<typeof findProjectRow>>>;

/** Reads one project by its id or by its profile's slug. */
export const getProjectRow = async ({
  db,
  where,
}: {
  db: DbClient;
  where: ProjectWhere;
}): Promise<Project | null> => {
  const row = await findProjectRow({ db, where });
  return row ? toProject(row) : null;
};

export const toProject = (row: ProjectRow): Project => {
  const { profile } = row;
  const place = profile.locations[0]?.location;

  return {
    id: row.id,
    profileId: row.profileId,
    processInstanceId: row.processInstanceId,
    name: profile.name,
    slug: profile.slug,
    description: profile.bio,
    website: profile.website,
    headerImage: profile.headerImage,
    location: place?.location
      ? {
          placeId: place.placeId,
          address: place.address,
          lat: place.location.y,
          lng: place.location.x,
        }
      : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
};
