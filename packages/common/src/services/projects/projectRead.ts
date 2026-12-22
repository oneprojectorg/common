import type { AnyColumn, DbClient } from '@op/db/client';
import type { Profile } from '@op/db/schema';

import {
  currentProjectStatus,
  parseProjectStatus,
  projectIsOnHold,
  projectStatusUpdatedAt,
} from './projectStatus';
import type { ProjectStatus } from './schemas';
import { liveStewardLinkFilter } from './stewardLinks';

type ProjectLocation = {
  placeId: string;
  address: string | null;
  lat: number;
  lng: number;
};

type ProjectHeaderImage = {
  id: string;
  name: string | null;
  metadata: unknown;
};

export type ProjectSteward = {
  id: string;
  name: string;
  slug: string;
  type: Profile['type'];
  /** The organization's one-line description. */
  bio: string | null;
  avatarImage: ProjectHeaderImage | null;
  /** When the organization accepted. Null while the ask is pending. */
  acceptedAt: string | null;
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
  stewards: ProjectSteward[];
  /** The phase, `dropped` or `archived`. A project on hold keeps its phase here. */
  status: ProjectStatus;
  /** Whether the project is on hold in its phase. */
  onHold: boolean;
  /** When the status or the hold was set. Null while the project has the default status. */
  statusUpdatedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

/**
 * The steward links of a project, accepted first. Postgres sorts a null last
 * in ascending order, so the pending links follow the accepted ones.
 */
const projectStewardShape = {
  columns: { acceptedAt: true },
  with: {
    stewardProfile: {
      columns: { id: true, name: true, slug: true, type: true, bio: true },
      with: {
        avatarImage: {
          columns: { id: true, name: true, metadata: true },
        },
      },
    },
  },
  orderBy: { acceptedAt: 'asc', createdAt: 'asc', id: 'asc' },
} as const;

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
    stewards: projectStewardShape,
  },
  extras: {
    status: (table: { profileId: AnyColumn; processInstanceId: AnyColumn }) =>
      currentProjectStatus({
        profileId: table.profileId,
        processInstanceId: table.processInstanceId,
      }).as('status'),
    onHold: (table: { profileId: AnyColumn }) =>
      projectIsOnHold(table.profileId).as('on_hold'),
    statusUpdatedAt: (table: { profileId: AnyColumn }) =>
      projectStatusUpdatedAt(table.profileId).as('status_updated_at'),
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
    stewards: row.stewards.map(toProjectSteward),
    status: parseProjectStatus(row.status),
    onHold: row.onHold,
    statusUpdatedAt: row.statusUpdatedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
};

/** Reads every live steward link of a project, accepted first, then pending. */
export const getProjectStewards = async ({
  db,
  profileId,
}: {
  db: DbClient;
  profileId: string;
}): Promise<ProjectSteward[]> => {
  const rows = await db.query.profileStewards.findMany({
    ...projectStewardShape,
    where: { profileId, ...liveStewardLinkFilter },
  });

  return rows.map(toProjectSteward);
};

const toProjectSteward = ({
  acceptedAt,
  stewardProfile,
}: ProjectRow['stewards'][number]): ProjectSteward => ({
  ...stewardProfile,
  acceptedAt,
});
