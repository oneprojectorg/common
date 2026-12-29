import {
  PROJECT_HISTORY_EVENT_TYPES,
  list,
  locationValueSchema,
  moneyAmountSchema,
  paginated,
  projectPhaseStatusSchema,
  projectStatusSchema,
  total,
} from '@op/common/client';
import { cadenceSchema } from '@op/types/cadence';
import { z } from 'zod';

import { baseProfileEncoder } from './baseProfile';
import { storageItemEncoder } from './storageItem';

const projectLocationEncoder = z.object({
  placeId: z.string(),
  address: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
});

const projectStewardEncoder = baseProfileEncoder
  .pick({
    id: true,
    name: true,
    slug: true,
    type: true,
    bio: true,
    avatarImage: true,
  })
  .extend({
    /** When the organization accepted. Null while the ask is pending. */
    acceptedAt: z.string().nullable(),
  });

export const projectEncoder = z.object({
  id: z.uuid(),
  profileId: z.uuid(),
  processInstanceId: z.uuid().nullable(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  website: z.string().nullable(),
  headerImage: storageItemEncoder.nullable(),
  location: projectLocationEncoder.nullable(),
  stewards: z.array(projectStewardEncoder),
  /** The phase, or `archived`. A project on hold keeps its phase here. */
  status: projectStatusSchema,
  /** Whether the project is on hold in its phase. */
  onHold: z.boolean(),
  /** When the status or the hold was set. Null while the project has the default status. */
  statusUpdatedAt: z.string().nullable(),
  /** How often the stewards post an update. Null for no set cadence. */
  updateCadence: cadenceSchema.nullable(),
  /** The earliest update still owed, a UTC day. Null when the project owes none. */
  nextUpdateDueOn: z.iso.date().nullable(),
  /** Whether `nextUpdateDueOn` is before today, in UTC. */
  isUpdateOverdue: z.boolean(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});

export type Project = z.infer<typeof projectEncoder>;

/** A project on the Projects list. */
export const listedProjectEncoder = projectEncoder.extend({
  /** When the newest update was posted. Null when the project has none. */
  lastUpdatedAt: z.string().nullable(),
  /** How many proposals the project was made from. 0 from scratch. */
  proposalCount: z.number().int(),
  /** The amount of a project made from one proposal. Null for none. */
  amount: moneyAmountSchema.nullable(),
  /** The categories every proposal of the project has. */
  categories: z.array(z.string()),
});

export type ListedProject = z.infer<typeof listedProjectEncoder>;

/** A profile that stewards at least one project of a list. */
export const projectStewardProfileEncoder = projectStewardEncoder.pick({
  id: true,
  name: true,
  slug: true,
  type: true,
  avatarImage: true,
});

export type ProjectStewardProfile = z.infer<
  typeof projectStewardProfileEncoder
>;

/** How many projects of a list have each status. A status none has is left out. */
export const projectStatusCountsEncoder = list(
  z.object({
    /** The phase id, or `archived`. */
    status: z.string(),
    projectCount: z.number().int(),
    /** How many of those projects are on hold in that phase. */
    onHoldProjectCount: z.number().int(),
    /** How many of those projects are late with an update. */
    overdueProjectCount: z.number().int(),
  }),
);

/** The project's steward links after a change to them, accepted first. */
export const projectStewardsEncoder = projectEncoder.pick({
  id: true,
  stewards: true,
});

/** What the caller may do on the project. For the UI only, not a gate. */
const projectAccessEncoder = z.object({
  update: z.boolean(),
  delete: z.boolean(),
  admin: z.boolean(),
  /** Whether the caller may set how often the stewards post an update. */
  setUpdateCadence: z.boolean(),
});

/** The profile that made a status change. */
const projectStatusActorEncoder = baseProfileEncoder.pick({
  id: true,
  name: true,
  slug: true,
  type: true,
});

/** Why and when the project was archived. */
const projectArchiveEncoder = z.object({
  archivedAt: z.string(),
  /** Null when the profile was deleted. */
  archivedBy: projectStatusActorEncoder.nullable(),
  /** The reason update's text. Null when the update was deleted. */
  note: z.string().nullable(),
});

/** The decision process a project came from. */
const projectProcessEncoder = z.object({
  id: z.uuid(),
  name: z.string(),
  /** The slug of the process's decision profile. Null for a legacy process. */
  slug: z.string().nullable(),
  /** False when a person runs the process. */
  isRunByOrganization: z.boolean(),
  /** The name of the organization that runs the process. Null when a person runs it. */
  organizationName: z.string().nullable(),
});

/** A proposal a project was made from. */
const projectProposalEncoder = z.object({
  id: z.uuid(),
  /** The proposal's profile, which its page is addressed by. */
  profileId: z.uuid(),
  title: z.string(),
  submittedAt: z.string(),
  /** Null when unknown, gone, or the caller cannot read the proposal. */
  submittedBy: baseProfileEncoder
    .pick({ id: true, name: true, slug: true, type: true })
    .extend({ isAnonymous: z.boolean() })
    .nullable(),
  /** When a successful results run first selected it. Null when none did. */
  selectedAt: z.string().nullable(),
  voteCount: z.number().int(),
});

export const projectWithAccessEncoder = projectEncoder.extend({
  access: projectAccessEncoder,
  /** The phases the project moves through, in order. */
  phases: z.array(projectPhaseStatusSchema),
  /** The latest status that is neither `archived` nor `on_hold`, which the phase track shows. */
  phase: projectStatusSchema,
  /** When the phase was set. Null while the project has the default status. */
  phaseUpdatedAt: z.string().nullable(),
  /** When the project last reached each phase, by phase id. A restore reaches none. */
  phaseReachedDates: z.record(z.string(), z.string()),
  /** The phase before the current one. Null when it had none. */
  previousPhase: projectStatusSchema.nullable(),
  /** Null while the project is not archived. */
  archive: projectArchiveEncoder.nullable(),
  /** The first sentence of the update that set the status, or the hold. Null when archived or set without an update. */
  statusReason: z.string().nullable(),
  /** The pending stewardships the caller may accept or decline. */
  answerableStewardProfileIds: z.array(z.uuid()),
  /** The accepted stewards the caller may post an update as, in the stewards' order. */
  updateAuthorProfileIds: z.array(z.uuid()),
  /** Null for a project made from scratch. */
  process: projectProcessEncoder.nullable(),
  /** The proposals the project was made from. Empty from scratch. */
  proposals: z.array(projectProposalEncoder),
  /** The amount of a project made from one proposal. Null for none, or from scratch. */
  amount: moneyAmountSchema.nullable(),
  /** The categories every proposal of the project has. Empty from scratch. */
  categories: z.array(z.string()),
  /** The top-level updates the caller can see in the project's timeline. */
  updateCount: z.number().int().nonnegative(),
  /** When the newest update was posted. Null when the project has none. */
  lastUpdatedAt: z.string().nullable(),
  /** The stewards linked when the project was created, else the profile that created it. Empty when neither is known. */
  creators: z.array(projectStatusActorEncoder),
});

export type ProjectWithAccess = z.infer<typeof projectWithAccessEncoder>;

/** The projects one `createFromProposals` call made, in the order asked. */
export const createdProjectsEncoder = z.object({
  items: z.array(projectEncoder),
});

export const deletedProjectEncoder = z.object({
  id: z.uuid(),
});

/** The project's status after `setStatus`. */
export const projectStatusEncoder = projectEncoder.pick({
  id: true,
  status: true,
  onHold: true,
  statusUpdatedAt: true,
});

/** The phases every project of a process moves through, in order. */
export const projectPhasesEncoder = z.object({
  phases: z.array(projectPhaseStatusSchema),
});

/**
 * One page of the project's timeline, newest first: the status of each update,
 * and the archive and restore changes that have no update.
 */
export const projectUpdateStatusesEncoder = list(
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('post'),
      postId: z.uuid(),
      /** The status the update moved the project to, or had when it was posted. */
      status: projectStatusSchema,
      isStatusChange: z.boolean(),
      /** What the update did to a hold, or `on_hold` when it was posted during one. Null for neither. */
      hold: z.enum(['put_on_hold', 'resumed', 'on_hold']).nullable(),
    }),
    z.object({
      type: z.enum(['archived', 'restored']),
      id: z.uuid(),
      createdAt: z.string(),
      /** Null when the profile was deleted. */
      createdByProfile: projectStatusActorEncoder.nullable(),
    }),
  ]),
);

export type ProjectTimelineItem = z.infer<
  typeof projectUpdateStatusesEncoder
>['items'][number];

const projectHistoryProfileEncoder = baseProfileEncoder
  .pick({
    id: true,
    name: true,
    slug: true,
    type: true,
    avatarImage: true,
  })
  .extend({ isAnonymous: z.boolean() });

/** One page of a project's history, newest first. */
export const projectHistoryEncoder = paginated(
  z.object({
    id: z.string(),
    type: z.enum(PROJECT_HISTORY_EVENT_TYPES),
    occurredAt: z.string(),
    /** Who created the project or set the status, the steward organization, or the proposal's submitter. Null when unknown or not readable. */
    profile: projectHistoryProfileEncoder.nullable(),
    /** The steward organizations linked and accepted at creation, on a `created` event. Empty for other events. */
    stewards: z.array(projectHistoryProfileEncoder),
    /** The phase a `status_changed` or `resumed` event moved the project to. */
    status: projectStatusSchema.nullable(),
    /** The reason of an `archived` event. Null when its update is gone or hidden. */
    note: z.string().nullable(),
    /** The proposal of a `proposal_submitted` or `proposal_selected` event. */
    proposalId: z.string().nullable(),
    /** The votes of a selected proposal. Null on a single proposal's submitted row. */
    voteCount: z.number().int().nullable(),
  }),
);

export type ProjectHistoryEvent = z.infer<
  typeof projectHistoryEncoder
>['items'][number];

/** One page of the people and organizations that follow a project, with their total. */
export const projectFollowersEncoder = paginated(
  baseProfileEncoder.pick({
    id: true,
    name: true,
    slug: true,
    type: true,
    bio: true,
    avatarImage: true,
  }),
).extend({ total });

export type ProjectFollower = z.infer<
  typeof projectFollowersEncoder
>['items'][number];

/** The projects that proposals of one process are in, several per proposal, newest first. */
export const proposalProjectsEncoder = z.object({
  items: z.array(
    z.object({
      proposalId: z.uuid(),
      projectId: z.uuid(),
      slug: z.string(),
      name: z.string(),
      status: projectEncoder.shape.status,
      onHold: projectEncoder.shape.onHold,
    }),
  ),
  /** Whether the caller may make projects from the process's proposals. */
  canCreateProjects: z.boolean(),
  /** How many projects the process has. */
  processProjectCount: z.number().int(),
});

export type ProposalProjects = z.infer<typeof proposalProjectsEncoder>;

const prefillProfileEncoder = baseProfileEncoder.pick({
  id: true,
  name: true,
  avatarImage: true,
});

/** The details a project made from proposals starts with. */
export const projectProposalPrefillEncoder = z.object({
  name: z.string(),
  description: z.string(),
  location: locationValueSchema,
  /** Null when a person runs the process: the caller picks the stewards. */
  steward: prefillProfileEncoder.nullable(),
  /** The proposals that a person submitted as an organization, with it. */
  submitterOrganizations: z.array(
    z.object({ proposalId: z.string(), organization: prefillProfileEncoder }),
  ),
  process: z.object({ name: z.string() }),
  /** How many profiles follow at least one of the proposals, each once. */
  followerCount: z.number().int(),
  proposal: z.object({
    budget: moneyAmountSchema.nullable(),
    categories: z.array(z.string()),
    voteCount: z.number().int().nullable(),
    submittedBy: z.object({ name: z.string() }).nullable(),
  }),
});

export type ProjectProposalPrefill = z.infer<
  typeof projectProposalPrefillEncoder
>;

const stewardshipAskProfileEncoder = baseProfileEncoder.pick({
  id: true,
  name: true,
  slug: true,
  type: true,
  avatarImage: true,
});

/** One page of the pending stewardship asks that the caller may answer. */
export const stewardshipAsksEncoder = paginated(
  z.object({
    id: z.uuid(),
    project: z.object({ id: z.uuid(), name: z.string(), slug: z.string() }),
    /** The organization that is asked to steward the project. */
    stewardProfile: stewardshipAskProfileEncoder,
    /** The project's first accepted steward, else the process organization. */
    askerOrganization: stewardshipAskProfileEncoder.nullable(),
    askedAt: z.string().nullable(),
  }),
);

export type StewardshipAsk = z.infer<
  typeof stewardshipAsksEncoder
>['items'][number];

/** One page of the processes with selected proposals that are not a project yet. */
export const processesWithUnconvertedProposalsEncoder = paginated(
  z.object({
    processInstanceId: z.uuid(),
    name: z.string(),
    slug: z.string(),
    heroImage: z.string().nullable(),
    unconvertedProposalCount: z.number().int(),
    selectedAt: z.string().nullable(),
  }),
);

export type ProcessWithUnconvertedProposals = z.infer<
  typeof processesWithUnconvertedProposalsEncoder
>['items'][number];

/** One page of the selected proposals that the caller may make a project from. */
export const unconvertedProposalsEncoder = paginated(
  z.object({
    proposalId: z.uuid(),
    proposalProfileId: z.uuid(),
    title: z.string(),
    processInstanceId: z.uuid(),
    processName: z.string(),
    submittedBy: z
      .object({
        id: z.uuid(),
        name: z.string(),
        avatarImageName: z.string().nullable(),
      })
      .nullable(),
    voteCount: z.number().int().nullable(),
    selectedAt: z.string().nullable(),
  }),
);

export type UnconvertedProposal = z.infer<
  typeof unconvertedProposalsEncoder
>['items'][number];
