import { cadenceSchema } from '@op/types/cadence';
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
 * What a phase means, from its place in the list: the first phase is not
 * started, the last is complete, and every phase between is in progress.
 * Dots, the phase track and the list filter across processes read the kind,
 * not the phase id. A process does not store it.
 */
export const PROJECT_PHASE_KINDS = [
  'not_started',
  'in_progress',
  'complete',
] as const;

export type ProjectPhaseKind = (typeof PROJECT_PHASE_KINDS)[number];

/** The kind of a status: the kind of its phase, `dropped` or `archived`. */
export const PROJECT_STATUS_KINDS = [
  ...PROJECT_PHASE_KINDS,
  'dropped',
  'archived',
] as const;

export type ProjectStatusKind = (typeof PROJECT_STATUS_KINDS)[number];

export const isProjectStatusKind = (
  value: string,
): value is ProjectStatusKind =>
  PROJECT_STATUS_KINDS.some((kind) => kind === value);

/** The kind of the phase at `index` of a list of `phaseCount` phases. */
export const getProjectPhaseKind = ({
  index,
  phaseCount,
}: {
  index: number;
  phaseCount: number;
}): ProjectPhaseKind => {
  if (index === 0) {
    return 'not_started';
  }

  return index === phaseCount - 1 ? 'complete' : 'in_progress';
};

/** The colors a process can give a phase. Null is the color of its kind. */
export const PROJECT_PHASE_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'gray',
] as const;

export type ProjectPhaseColor = (typeof PROJECT_PHASE_COLORS)[number];

export const projectPhaseColorSchema = z.enum(PROJECT_PHASE_COLORS);

/** The status that hides a project's phase until a steward restores it. */
export const ARCHIVED_PROJECT_STATUS = 'archived' satisfies ProjectStatusKind;

/**
 * The status that pauses a project in its phase until a steward resumes it or
 * moves it. Never a phase: the project keeps the phase it had.
 */
export const ON_HOLD_PROJECT_STATUS = 'on_hold';

/**
 * The status of a project that stopped. Never a phase: the project keeps the
 * phase it was dropped in, and a move to a phase takes it back up.
 */
export const DROPPED_PROJECT_STATUS = 'dropped' satisfies ProjectStatusKind;

/** The status kinds of a project that owes no more updates. */
export const PROJECT_STATUS_KINDS_WITHOUT_UPDATES: ProjectStatusKind[] = [
  'complete',
  'dropped',
  'archived',
];

/** Status values that a process cannot use as a phase id. */
export const RESERVED_PROJECT_STATUSES: string[] = [
  ARCHIVED_PROJECT_STATUS,
  ON_HOLD_PROJECT_STATUS,
  DROPPED_PROJECT_STATUS,
];

export const PROJECT_PHASES_MIN_COUNT = 2;
export const PROJECT_PHASES_MAX_COUNT = 10;
export const PROJECT_PHASE_LABEL_MAX_LENGTH = 60;

/**
 * A phase id: a default phase's id is its kind, a new phase gets a short
 * generated id. Never derived from the label, so a rename keeps it.
 */
const projectPhaseIdSchema = z
  .string()
  .regex(/^[a-z0-9_]{1,32}$/)
  .refine((id) => !RESERVED_PROJECT_STATUSES.includes(id), {
    message: 'Archived, on hold and dropped are not phases',
  });

/**
 * `label` is null for a default phase whose label nobody changed, so each
 * reader sees it translated. A phase with any other id needs a label.
 */
export const projectPhaseSchema = z
  .object({
    id: projectPhaseIdSchema,
    label: z
      .string()
      .trim()
      .min(1)
      .max(PROJECT_PHASE_LABEL_MAX_LENGTH)
      .nullable(),
    /** Omit or null for the color of the phase's kind. */
    color: projectPhaseColorSchema.nullable().default(null),
  })
  .refine(
    ({ id, label }) =>
      label !== null || PROJECT_PHASE_KINDS.some((kind) => kind === id),
    { message: 'A phase that is not a default phase needs a label' },
  );

/** A phase as a process stores it in `config.projectPhases`. */
export type ProjectPhase = z.infer<typeof projectPhaseSchema>;

/** The ordered phases of a process's projects. */
export const projectPhasesSchema = z
  .array(projectPhaseSchema)
  .min(PROJECT_PHASES_MIN_COUNT)
  .max(PROJECT_PHASES_MAX_COUNT)
  .refine(
    (phases) => new Set(phases.map(({ id }) => id)).size === phases.length,
    { message: 'Each phase needs its own id' },
  );

/**
 * A status as the API returns it. `label` is null for a phase of the default
 * list, for `dropped` and for `archived`: the client translates those by
 * their id. `color` is null for every status but a phase given a color.
 */
export const projectStatusSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  kind: z.enum(PROJECT_STATUS_KINDS),
  color: projectPhaseColorSchema.nullable(),
});

export type ProjectStatus = z.infer<typeof projectStatusSchema>;

/** One phase of a project's list, as the API returns it. */
export const projectPhaseStatusSchema = projectStatusSchema.extend({
  kind: z.enum(PROJECT_PHASE_KINDS),
});

export type ProjectPhaseStatus = z.infer<typeof projectPhaseStatusSchema>;

/** A status is text, so the service checks it against the project's phases. */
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

/** The intervals, in months, that a project's update cadence can have. */
export const PROJECT_UPDATE_CADENCE_MONTHS = [1, 3, 6] as const;

export const DEFAULT_PROJECT_UPDATE_CADENCE_MONTHS = 3;

/**
 * How often the stewards post an update: every few months from the day it is
 * set, or on dates of their own. Null for no set cadence.
 */
export const projectUpdateCadenceInputSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('interval'),
      months: z.literal(PROJECT_UPDATE_CADENCE_MONTHS),
    }),
    z.object({
      kind: z.literal('dates'),
      dates: cadenceSchema.options[1].shape.dates,
    }),
  ])
  .nullable();

export type ProjectUpdateCadenceInput = z.infer<
  typeof projectUpdateCadenceInputSchema
>;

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
  /** Omit for no set cadence. */
  updateCadence: projectUpdateCadenceInputSchema.optional(),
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
  /** More stewards of this project only, beside the stewards of every project. */
  stewardProfileIds: stewardProfileIdsSchema.optional(),
});

/**
 * Projects made from proposals of one process, all or none. The organization
 * that runs the process stewards each, beside the organizations listed.
 */
export const createProjectsFromProposalsInputSchema = z.object({
  processInstanceId: z.uuid(),
  /**
   * The organizations that steward every project. A person-run process needs
   * at least one that the caller may create in, here or per project.
   */
  stewardProfileIds: stewardProfileIdsSchema.optional(),
  /** The update cadence of every project. Omit for no set cadence. */
  updateCadence: projectUpdateCadenceInputSchema.optional(),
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

export const setProjectUpdateCadenceInputSchema = z.object({
  projectId: z.uuid(),
  updateCadence: projectUpdateCadenceInputSchema,
});

export type SetProjectUpdateCadenceInput = z.infer<
  typeof setProjectUpdateCadenceInputSchema
>;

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

/**
 * Orders of the Projects list: newest first by creation, or by the newest
 * update (creation for a project with none); by phase in the order of the
 * project's process, archived last; by name, A to Z; or by the next update
 * due, soonest first, with the projects that owe none last.
 */
export const PROJECT_LIST_ORDERS = [
  'created',
  'lastUpdated',
  'status',
  'name',
  'nextUpdateDue',
] as const;

export type ProjectListOrder = (typeof PROJECT_LIST_ORDERS)[number];

/** The filters of the Projects list, which its stewards and status counts take too. */
const projectFiltersSchema = z.object({
  /** Only projects that this profile stewards. Omit for every steward. */
  stewardProfileId: z.uuid().optional(),
  /** Only projects that an organization of the caller stewards. */
  stewardedByCallerOrganizations: z.boolean().optional(),
  /** Only projects that the caller's current profile follows. */
  followedByCaller: z.boolean().optional(),
  /** Only projects with one of these statuses (phase ids). Omit for every status. */
  statuses: z
    .array(statusSchema)
    .min(1)
    .max(PROJECT_PHASES_MAX_COUNT + 1)
    .optional(),
  /** Only projects whose status is of one of these kinds. Omit for every kind. */
  statusKinds: z
    .array(z.enum(PROJECT_STATUS_KINDS))
    .min(1)
    .max(PROJECT_STATUS_KINDS.length)
    .optional(),
  /** Only projects of these decision processes. Omit for every project. */
  processInstanceIds: z
    .array(z.uuid())
    .min(1)
    .max(PROJECT_PROCESS_FILTER_MAX_COUNT)
    .optional(),
});

export type ProjectFilters = z.infer<typeof projectFiltersSchema>;

export const listProjectsInputSchema = paginationInput('md')
  .extend({
    /** The order of the list. Omit for `created`. A cursor holds its order. */
    orderBy: z.enum(PROJECT_LIST_ORDERS).optional(),
  })
  .extend(projectFiltersSchema.shape);

export type ListProjectsInput = z.infer<typeof listProjectsInputSchema>;

/** The pending stewardship asks the caller may answer, newest first. */
export const listStewardshipAsksInputSchema = paginationInput('sm');

export type ListStewardshipAsksInput = z.infer<
  typeof listStewardshipAsksInputSchema
>;

/**
 * The processes in which the caller may make projects from proposals and
 * whose current selection has proposals that are not a project yet, newest
 * results first.
 */
export const listProcessesWithUnconvertedProposalsInputSchema =
  paginationInput('sm');

export type ListProcessesWithUnconvertedProposalsInput = z.infer<
  typeof listProcessesWithUnconvertedProposalsInputSchema
>;

/**
 * The selected proposals the caller may make a project from and that are not
 * a project yet, across processes, newest selection first.
 */
export const listUnconvertedProposalsInputSchema = paginationInput('md').extend(
  {
    /** Words to find in the proposal's title or its submitter's name. Omit for all. */
    query: z.string().trim().max(PROJECT_NAME_MAX_LENGTH).optional(),
  },
);

export type ListUnconvertedProposalsInput = z.infer<
  typeof listUnconvertedProposalsInputSchema
>;

/** The steward profiles of the projects that match the filters, A to Z. */
export const listProjectStewardsInputSchema = paginationInput('lg').extend(
  projectFiltersSchema.shape,
);

export type ListProjectStewardsInput = z.infer<
  typeof listProjectStewardsInputSchema
>;

/** How many projects that match the filters have each status. */
export const getProjectStatusCountsInputSchema = projectFiltersSchema;

export const setProjectStatusInputSchema = z.object({
  projectId: z.uuid(),
  status: statusSchema,
  /** The update that announces the change. Omit for none; `archived`, `on_hold` and `dropped` need one. */
  postId: z.uuid().optional(),
  /** The steward organization a change without an update is made as. Omit with `postId`, or for the only one the caller may act as. */
  authorProfileId: z.uuid().optional(),
});

export type SetProjectStatusInput = z.infer<typeof setProjectStatusInputSchema>;

export const restoreProjectInputSchema = projectRefInputSchema.extend({
  /** The steward organization the restore is made as. Omit for the only one the caller may act as. */
  authorProfileId: z.uuid().optional(),
});

export type RestoreProjectInput = z.infer<typeof restoreProjectInputSchema>;

export const getProjectPhasesInputSchema = z.object({
  processInstanceId: z.uuid(),
});

/** The full ordered list: a phase left out is deleted. */
export const updateProjectPhasesInputSchema = z.object({
  processInstanceId: z.uuid(),
  phases: projectPhasesSchema,
});

export type UpdateProjectPhasesInput = z.infer<
  typeof updateProjectPhasesInputSchema
>;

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
  'proposal_submitted',
  'proposal_selected',
  'created',
  'steward_added',
  'steward_joined',
  'steward_removed',
  'status_changed',
  'archived',
  'restored',
  'put_on_hold',
  'resumed',
] as const;

export type ProjectHistoryEventType =
  (typeof PROJECT_HISTORY_EVENT_TYPES)[number];

export const listProjectHistoryInputSchema = paginationInput('sm').extend({
  projectId: z.uuid(),
});

export type ListProjectHistoryInput = z.infer<
  typeof listProjectHistoryInputSchema
>;

export const listProjectFollowersInputSchema = paginationInput('md').extend({
  projectId: z.uuid(),
});

export type ListProjectFollowersInput = z.infer<
  typeof listProjectFollowersInputSchema
>;
