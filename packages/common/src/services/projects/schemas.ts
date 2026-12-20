import { z } from 'zod';

import { PAGE_LIMIT, paginationInput } from '../../utils/pagination';
import { locationValueSchema } from '../decision/proposalDataSchema';
import {
  LOCATION_PLACE_ID_MAX_LENGTH,
  PROJECT_FALLBACK_PLACE_ID_PREFIX,
  PROPOSAL_FALLBACK_PLACE_ID_PREFIX,
} from '../profile/locationPlaceIds';
import { httpUrlSchema } from '../resources/constants';

/** `profiles.name` is `varchar(256)`. */
export const PROJECT_NAME_MAX_LENGTH = 256;
/** `profiles.bio` is `text`; this cap keeps one description to a page. */
export const PROJECT_DESCRIPTION_MAX_LENGTH = 5000;
/** `profiles.website` is `varchar(255)`. */
export const PROJECT_WEBSITE_MAX_LENGTH = 255;
/** How many steward links one project can have, pending links included. */
export const PROJECT_STEWARDS_MAX_COUNT = 10;
/** How many decision processes one `projects.list` call can filter on. */
const PROJECT_PROCESS_FILTER_MAX_COUNT = 10;

/**
 * The statuses of a project, in the order a project moves through them.
 * `archived` is set only by the archive action, and restore leaves it.
 */
export const PROJECT_STATUSES = [
  'not_started',
  'in_progress',
  'complete',
  'dropped',
  'archived',
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** The status that hides a project's phase until a steward restores it. */
export const ARCHIVED_PROJECT_STATUS = 'archived' satisfies ProjectStatus;

/** The status of a project that has no status update. */
export const DEFAULT_PROJECT_STATUS = 'not_started' satisfies ProjectStatus;

export const isProjectStatus = (value: string): value is ProjectStatus =>
  PROJECT_STATUSES.some((status) => status === value);

/** A status is text, so the service checks it against the project statuses. */
const statusSchema = z.string().min(1).max(64);

const projectNameSchema = z.string().trim().min(1).max(PROJECT_NAME_MAX_LENGTH);

const projectDescriptionSchema = z
  .string()
  .trim()
  .max(PROJECT_DESCRIPTION_MAX_LENGTH);

const projectWebsiteSchema = z
  .string()
  .trim()
  .max(PROJECT_WEBSITE_MAX_LENGTH)
  .pipe(httpUrlSchema);

const FALLBACK_PLACE_ID_PREFIXES = [
  PROJECT_FALLBACK_PLACE_ID_PREFIX,
  PROPOSAL_FALLBACK_PLACE_ID_PREFIX,
];

export const projectLocationSchema = locationValueSchema
  .refine(
    (location) =>
      location?.placeId == null ||
      location.placeId.length <= LOCATION_PLACE_ID_MAX_LENGTH,
    {
      message: `Must be at most ${LOCATION_PLACE_ID_MAX_LENGTH} characters`,
      path: ['placeId'],
    },
  )
  .refine(
    (location) => {
      const placeId = location?.placeId;
      return (
        placeId == null ||
        !FALLBACK_PLACE_ID_PREFIXES.some((prefix) => placeId.startsWith(prefix))
      );
    },
    { message: 'Must be a geocoded place id', path: ['placeId'] },
  );

/** The profiles of steward organizations. */
const stewardProfileIdsSchema = z
  .array(z.uuid())
  .min(1)
  .max(PROJECT_STEWARDS_MAX_COUNT);

export const createProjectInputSchema = z.object({
  /** The profiles of the organizations that steward the project. */
  stewardProfileIds: stewardProfileIdsSchema,
  name: projectNameSchema,
  description: projectDescriptionSchema.optional(),
  website: projectWebsiteSchema.optional(),
  location: projectLocationSchema,
});

export type CreateProjectInput = z.infer<typeof createProjectInputSchema>;

/** How many proposals one project can be made from in one call. */
export const PROJECT_PROPOSALS_MAX_COUNT = 10;

/** Proposals of one decision process, by their proposal ids. */
export const projectProposalsInputSchema = z.object({
  processInstanceId: z.uuid(),
  proposalIds: z.array(z.uuid()).min(1).max(PROJECT_PROPOSALS_MAX_COUNT),
});

export type ProjectProposalsInput = z.infer<typeof projectProposalsInputSchema>;

/** How many projects one `projects.createFromProposals` call can make. */
export const PROJECTS_FROM_PROPOSALS_MAX_COUNT = 50;

/**
 * One project made from proposals. An absent detail starts from the first
 * proposal; a `null` location makes the project without one.
 */
const projectFromProposalsSchema = z.object({
  proposalIds: z.array(z.uuid()).min(1).max(PROJECT_PROPOSALS_MAX_COUNT),
  name: projectNameSchema.optional(),
  description: projectDescriptionSchema.optional(),
  website: projectWebsiteSchema.optional(),
  location: projectLocationSchema,
});

/**
 * Projects made from proposals of one process, all or none. The organization
 * that runs the process stewards each.
 */
export const createProjectsFromProposalsInputSchema = z.object({
  processInstanceId: z.uuid(),
  projects: z
    .array(projectFromProposalsSchema)
    .min(1)
    .max(PROJECTS_FROM_PROPOSALS_MAX_COUNT),
});

export type CreateProjectsFromProposalsInput = z.infer<
  typeof createProjectsFromProposalsInputSchema
>;

/** The proposals of one page of a process's results. */
export const listProjectsByProposalsInputSchema = z.object({
  processInstanceId: z.uuid(),
  proposalIds: z.array(z.uuid()).max(PAGE_LIMIT.max),
});

export type ListProjectsByProposalsInput = z.infer<
  typeof listProjectsByProposalsInputSchema
>;

/** An absent field keeps its stored value; `null` clears it. */
export const updateProjectInputSchema = z.object({
  projectId: z.uuid(),
  name: projectNameSchema.optional(),
  description: projectDescriptionSchema.nullable().optional(),
  website: projectWebsiteSchema.nullable().optional(),
  location: projectLocationSchema,
});

export type UpdateProjectInput = z.infer<typeof updateProjectInputSchema>;

export const getProjectInputSchema = z.object({
  slug: z.string().min(1),
});

export const projectRefInputSchema = z.object({
  projectId: z.uuid(),
});

/** The input of `addStewards`, `acceptStewardships` and `removeStewards`. */
export const projectStewardsInputSchema = z.object({
  projectId: z.uuid(),
  stewardProfileIds: stewardProfileIdsSchema,
});

export type ProjectStewardsInput = z.infer<typeof projectStewardsInputSchema>;

/** Filters (process, organization, status) are added as optional fields. */
export const listProjectsInputSchema = paginationInput('md').extend({
  /** Only projects that this profile stewards. Omit for every steward. */
  stewardProfileId: z.uuid().optional(),
  /** Only projects that an organization of the caller stewards. */
  stewardedByCallerOrganizations: z.boolean().optional(),
  /** Only projects that the caller's current profile follows. */
  followedByCaller: z.boolean().optional(),
  /** Only projects with one of these statuses. Omit for every status. */
  statuses: z
    .array(statusSchema)
    .min(1)
    .max(PROJECT_STATUSES.length)
    .optional(),
  /** Only projects of these decision processes. Omit for every project. */
  processInstanceIds: z
    .array(z.uuid())
    .min(1)
    .max(PROJECT_PROCESS_FILTER_MAX_COUNT)
    .optional(),
});

export type ListProjectsInput = z.infer<typeof listProjectsInputSchema>;

export const setProjectStatusInputSchema = z.object({
  projectId: z.uuid(),
  status: statusSchema,
  /** The update that announces the change. Omit for none; `archived` needs one. */
  postId: z.uuid().optional(),
});

export type SetProjectStatusInput = z.infer<typeof setProjectStatusInputSchema>;

/** A `created_at` that a read returned, sent back as a bound. */
const timestampSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: 'Must be a date',
  });

/**
 * The updates in `postIds`, which is one page of the project's feed, and the
 * archive and restore events that fall in the page's dates.
 */
export const listProjectStatusUpdatesInputSchema = z.object({
  projectId: z.uuid(),
  postIds: z.array(z.uuid()).max(PAGE_LIMIT.max),
  /** The creation time of the page's oldest post. Omit on the last page. */
  since: timestampSchema.optional(),
  /** The creation time of the previous page's oldest post. Omit on the first page. */
  until: timestampSchema.optional(),
});

export type ListProjectStatusUpdatesInput = z.infer<
  typeof listProjectStatusUpdatesInputSchema
>;

/** What can happen to a project, as its History shows it. */
export const PROJECT_HISTORY_EVENT_TYPES = [
  'created',
  'steward_added',
  'steward_joined',
  'status_changed',
  'archived',
  'restored',
] as const;

export type ProjectHistoryEventType =
  (typeof PROJECT_HISTORY_EVENT_TYPES)[number];

export const listProjectHistoryInputSchema = paginationInput('sm').extend({
  projectId: z.uuid(),
});

export type ListProjectHistoryInput = z.infer<
  typeof listProjectHistoryInputSchema
>;
