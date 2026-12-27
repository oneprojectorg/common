import PostHogClient from '@op/analytics/client';

import {
  type DecisionCommonProperties,
  getDecisionCommonProperties,
} from './client-utils';

const posthog = PostHogClient();

/**
 * Analytics utility functions for tracking user events
 */

export interface AnalyticsEvent {
  distinctId: string;
  event: string;
  properties?: Record<string, any>;
}

export interface AnalyticsIdentify {
  distinctId: string;
  properties?: Record<string, any>;
}

/**
 * Track a single analytics event
 */
export async function trackEvent({
  distinctId,
  event,
  properties,
}: AnalyticsEvent): Promise<void> {
  posthog.capture({
    distinctId,
    event,
    properties,
  });
}

/**
 * Track event with context-aware distinct_id
 * Use this when you have access to the tRPC context with analyticsDistinctId.
 * Errors are caught and logged so analytics never breaks the calling flow.
 */
export async function trackEventWithContext(
  userId: string,
  event: string,
  properties?: Record<string, any>,
): Promise<void> {
  try {
    await trackEvent({
      distinctId: userId,
      event,
      properties,
    });
  } catch (err) {
    console.error(`Failed to track ${event}`, err);
  }
}

/**
 * Send queued events now. Call it at the end of a background job, where the
 * process can stop before the batch interval sends them.
 * Rejects when the send fails; the caller logs the error.
 */
export async function flushAnalytics(): Promise<void> {
  await posthog.flush();
}

/**
 * Set person properties
 */
export async function identifyUser({
  distinctId,
  properties,
}: AnalyticsIdentify): Promise<void> {
  posthog.identify({
    distinctId,
    properties,
  });
}

/**
 * Track multiple events in sequence
 */
export async function trackEvents(events: AnalyticsEvent[]): Promise<void> {
  if (events.length === 0) return;

  events.forEach(({ distinctId, event, properties }) => {
    posthog.capture({
      distinctId,
      event,
      properties,
    });
  });
}

/**
 * Track image upload analytics
 */
export async function trackImageUpload(
  userId: string,
  imageType: 'profile' | 'banner',
  isEdit: boolean,
): Promise<void> {
  const eventName =
    imageType === 'profile'
      ? isEdit
        ? 'profile_picture_successfully_edited'
        : 'profile_picture_successfully_uploaded'
      : isEdit
        ? 'banner_picture_successfully_edited'
        : 'banner_picture_successfully_uploaded';

  await trackEventWithContext(userId, eventName, undefined);
}

/**
 * Track user post creation with media analysis
 */
export async function trackUserPost(
  userId: string,
  content: string,
  attachments: Array<{ metadata: { mimetype: string } } | any>,
): Promise<void> {
  const hasFile = attachments.length > 0;
  const hasText = content.trim().length > 0;

  let mediaType = 'text_only';
  const properties: Record<string, any> = {};

  if (hasFile) {
    const firstFile = attachments[0];
    const mimeType = firstFile?.metadata?.mimetype;

    if (mimeType?.startsWith('image/')) {
      mediaType = 'image';
    } else if (mimeType?.startsWith('video/')) {
      mediaType = 'video';
    } else if (mimeType === 'application/pdf') {
      mediaType = 'pdf';
    } else {
      mediaType = 'file';
    }
    if (mimeType) properties.file_type = mimeType;
  } else {
    // Check for links in content
    const linkRegex = /https?:\/\/[^\s]+/g;
    const links = content.match(linkRegex);
    if (links && links.length > 0) {
      mediaType = 'link';
      properties.links_count = links.length;
    }
  }

  properties.has_text = hasText;
  properties.text_length = content.trim().length;

  await trackEventWithContext(userId, 'user_posted', {
    media: mediaType,
    ...properties,
  });
}

/**
 * Track funding toggle changes
 */
export async function trackFundingToggle(
  options: {
    organizationId: string;
  },
  changes: {
    isOfferingFunds?: boolean;
    isReceivingFunds?: boolean;
  },
): Promise<void> {
  const events: AnalyticsEvent[] = [];

  // Track individual toggle events
  if (changes.isOfferingFunds !== undefined) {
    events.push({
      distinctId: options.organizationId,
      event: 'toggle_offering_funding',
      properties: {
        enabled: changes.isOfferingFunds,
        organizationId: options.organizationId,
      },
    });
  }

  if (changes.isReceivingFunds !== undefined) {
    events.push({
      distinctId: options.organizationId,
      event: 'toggle_seeking_funding',
      properties: {
        enabled: changes.isReceivingFunds,
        organizationId: options.organizationId,
      },
    });
  }

  // Track events if any
  if (events.length > 0) {
    await trackEvents(events);
  }

  // Note: User identification with funding properties is now handled
  // automatically by the withAnalytics middleware
}

/**
 * Track relationship events
 */
export async function trackRelationshipAdded(
  userId: string,
  relationships: string[],
): Promise<void> {
  const events: AnalyticsEvent[] = [];
  const distinctId = userId;

  // Track general relationship add event
  events.push({
    distinctId,
    event: 'user_added_relationship',
    properties: {
      relationship_types: relationships,
      relationship_count: relationships.length,
    },
  });

  // Track specific funding relationships
  relationships.forEach((relationship) => {
    if (relationship === 'funding' || relationship === 'funds') {
      events.push({
        distinctId,
        event: 'user_added_relationship',
        properties: { type: 'funds' },
      });
    } else if (relationship === 'fundedBy' || relationship === 'fundedby') {
      events.push({
        distinctId,
        event: 'user_added_relationship',
        properties: { type: 'fundedby' },
      });
    } else if (relationship === 'mutualfunding') {
      events.push({
        distinctId,
        event: 'user_added_relationship',
        properties: { type: 'mutualfunding' },
      });
    }
  });

  await trackEvents(events);
}

/**
 * Track relationship acceptance
 */
export async function trackRelationshipAccepted(userId: string): Promise<void> {
  await trackEventWithContext(userId, 'user_accepted_relationship', undefined);
}

/**
 * Decision-making process analytics
 */

// Re-exported from the client-safe module so there is a single definition
// shared by server-side tracking here and client-side tracking in the app.
export { type DecisionCommonProperties, getDecisionCommonProperties };

/**
 * Track when a user views a decision-making process
 */
export async function trackProcessViewed(
  userId: string,
  processId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'process_viewed',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

/**
 * Track when a user submits a proposal
 */
export async function trackProposalSubmitted(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'proposal_submitted',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when a user views a proposal
 */
export async function trackProposalViewed(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'proposal_viewed',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when a user comments on a proposal
 */
export async function trackProposalCommented(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'proposal_commented',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when a user likes a proposal
 */
export async function trackProposalLiked(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'proposal_liked',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when a user follows a proposal
 */
export async function trackProposalFollowed(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'proposal_followed',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

export async function trackUserVoted(
  userId: string,
  processId: string,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'user_voted',
    getDecisionCommonProperties({ decisionInstanceId: processId }),
  );
}

/**
 * Track a reviewer's first draft save on an assignment (PENDING → IN_PROGRESS)
 */
export async function trackReviewStarted(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, unknown>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'review_started',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when a reviewer asks the author to revise a proposal
 */
export async function trackRevisionRequested(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, unknown>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'review_revision_requested',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when a reviewer withdraws their own revision request before the author
 * answers it.
 */
export async function trackRevisionRequestCancelled(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, unknown>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'review_revision_request_cancelled',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when an author resubmits a proposal in response to a revision request
 */
export async function trackRevisionResponseSubmitted(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, unknown>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'review_revision_submitted',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when a reviewer submits a review for one proposal
 */
export async function trackReviewSubmitted(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'review_submitted',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when a reviewer edits an already-submitted review; `was_out_of_date`
 * marks the re-affirm after a proposal revision.
 */
export async function trackReviewUpdated(
  userId: string,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, unknown>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'review_updated',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      proposalId,
      additionalProps,
    }),
  );
}

/**
 * Track when a reviewer finishes their entire review assignment list for a process
 */
export async function trackReviewQueueCompleted(
  userId: string,
  processId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'review_queue_completed',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

/**
 * Track when an admin publishes a decision process (DRAFT -> PUBLISHED)
 */
export async function trackAdminSetProcess(
  userId: string,
  processId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'admin_set_process',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

type ProcessFunnelProperties = {
  owner_profile_id: string | null;
  organization_id?: string;
  phase_count: number;
  phase_kinds: string[];
};

/**
 * Track when a user creates a decision process in the creation wizard
 */
export async function trackProcessCreated(
  userId: string,
  processId: string,
  additionalProps: ProcessFunnelProperties & { process_type: string },
): Promise<void> {
  await trackEventWithContext(
    userId,
    'process_created',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

/**
 * Track when one phase of a decision process is saved
 */
export async function trackPhaseSaved(
  userId: string,
  processId: string,
  additionalProps?: Record<string, unknown>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'phase_saved',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

/**
 * Track when a decision process is launched (DRAFT -> PUBLISHED)
 */
export async function trackProcessLaunched(
  userId: string,
  processId: string,
  additionalProps: ProcessFunnelProperties & { process_type?: string },
): Promise<void> {
  await trackEventWithContext(
    userId,
    'process_launched',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

/**
 * Track when an admin invites participants to a profile (e.g. a decision process)
 */
export async function trackAdminInvitedParticipants(
  userId: string,
  profileId: string,
  invitationCount: number,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(userId, 'admin_invited_participants', {
    profile_id: profileId,
    invitation_count: invitationCount,
    ...additionalProps,
  });
}

/**
 * Track when an admin assigns decision permissions to a role
 */
export async function trackAdminGaveRoles(
  userId: string,
  roleId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(userId, 'admin_gave_roles', {
    role_id: roleId,
    ...additionalProps,
  });
}

/**
 * Track when a user invites others to the platform / organization
 */
export async function trackUserInvited(
  userId: string,
  inviteCount: number,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(userId, 'user_invited', {
    invite_count: inviteCount,
    ...additionalProps,
  });
}

/**
 * Manual transition analytics
 */

export async function trackManualTransitionConfirmed(
  userId: string,
  processId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'manual_transition_confirmed',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

export async function trackManualSelectionSubmitted(
  userId: string,
  processId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'manual_selection_submitted',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

export async function trackPhaseEndDateChanged(
  userId: string,
  processId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    userId,
    'phase_end_date_changed',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

/**
 * Track every committed phase advance, manual or automatic.
 * Pass the instance id as `distinctId` when no user triggered the advance.
 */
export async function trackPhaseTransitionConfirmed(
  distinctId: string,
  processId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    distinctId,
    'phase_transition_confirmed',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

/**
 * Track when a process advances into its last (results) phase.
 */
export async function trackResultsPhaseReached(
  distinctId: string,
  processId: string,
  additionalProps?: Record<string, any>,
): Promise<void> {
  await trackEventWithContext(
    distinctId,
    'results_phase_reached',
    getDecisionCommonProperties({
      decisionInstanceId: processId,
      additionalProps,
    }),
  );
}

/**
 * Track when a user finishes setting up a new organization
 */
export async function trackOrganizationSetupComplete({
  userId,
  organizationId,
  source,
}: {
  userId: string;
  organizationId: string;
  /** Where the organization was created. Omit when the client did not say. */
  source?: 'onboarding' | 'create_menu';
}): Promise<void> {
  await trackEventWithContext(userId, 'organisation_setup_complete', {
    organization_id: organizationId,
    source,
  });
}

type ProjectEventParams = {
  userId: string;
  projectId: string;
  profileId: string;
  /** The process the project came from. Omit for a project from scratch. */
  processInstanceId?: string;
  hasLocation: boolean;
  hasWebsite: boolean;
};

const getProjectEventProperties = ({
  projectId,
  profileId,
  processInstanceId,
  hasLocation,
  hasWebsite,
}: ProjectEventParams) => ({
  project_id: projectId,
  profile_id: profileId,
  process_instance_id: processInstanceId,
  has_location: hasLocation,
  has_website: hasWebsite,
});

/**
 * Track when a user creates a project
 */
export async function trackProjectCreated({
  stewardProfileIds,
  proposalCount,
  updateCadence,
  ...params
}: ProjectEventParams & {
  /** The profiles of the organizations that steward the new project. */
  stewardProfileIds: string[];
  /** How many proposals the project was made from. 0 from scratch. */
  proposalCount: number;
  updateCadence: ProjectUpdateCadenceEventParams;
}): Promise<void> {
  await trackEventWithContext(params.userId, 'project_created', {
    ...getProjectEventProperties(params),
    ...getUpdateCadenceEventProperties(updateCadence),
    steward_profile_ids: stewardProfileIds,
    proposal_count: proposalCount,
  });
}

type ProjectUpdateCadenceEventParams = {
  kind: 'interval' | 'dates' | 'none';
  /** The interval in months. Omit unless `kind` is `interval`. */
  months?: number;
  /** How many dates the stewards set. Omit unless `kind` is `dates`. */
  dateCount?: number;
};

const getUpdateCadenceEventProperties = ({
  kind,
  months,
  dateCount,
}: ProjectUpdateCadenceEventParams) => ({
  update_cadence_kind: kind,
  update_cadence_months: months,
  update_cadence_date_count: dateCount,
});

/**
 * Track when a user sets how often the stewards of a project post an update
 */
export async function trackProjectUpdateCadenceSet({
  updateCadence,
  hasUpdateDue,
  ...params
}: ProjectEventParams & {
  updateCadence: ProjectUpdateCadenceEventParams;
  /** Whether the project owes an update after the change. */
  hasUpdateDue: boolean;
}): Promise<void> {
  await trackEventWithContext(params.userId, 'project_update_cadence_set', {
    ...getProjectEventProperties(params),
    ...getUpdateCadenceEventProperties(updateCadence),
    has_update_due: hasUpdateDue,
  });
}

/**
 * Track when a user updates a project
 */
export async function trackProjectUpdated(
  params: ProjectEventParams,
): Promise<void> {
  await trackEventWithContext(
    params.userId,
    'project_updated',
    getProjectEventProperties(params),
  );
}

/**
 * Track when a user deletes a project
 */
export async function trackProjectDeleted({
  userId,
  projectId,
  profileId,
}: {
  userId: string;
  projectId: string;
  profileId: string;
}): Promise<void> {
  await trackEventWithContext(userId, 'project_deleted', {
    project_id: projectId,
    profile_id: profileId,
  });
}

type ProjectStewardsEventParams = {
  userId: string;
  projectId: string;
  profileId: string;
  /** The profiles of the organizations that the change is about. */
  stewardProfileIds: string[];
};

const getProjectStewardsEventProperties = ({
  projectId,
  profileId,
  stewardProfileIds,
}: ProjectStewardsEventParams) => ({
  project_id: projectId,
  profile_id: profileId,
  steward_profile_ids: stewardProfileIds,
});

/**
 * Track when a project Admin asks organizations to steward a project
 */
export async function trackProjectStewardsAdded({
  pendingCount,
  ...params
}: ProjectStewardsEventParams & {
  /** How many of the new links wait for the organization to accept. */
  pendingCount: number;
}): Promise<void> {
  await trackEventWithContext(params.userId, 'project_stewards_added', {
    ...getProjectStewardsEventProperties(params),
    pending_count: pendingCount,
  });
}

/**
 * Track when steward links of a project are removed, declined or left
 */
export async function trackProjectStewardsRemoved(
  params: ProjectStewardsEventParams,
): Promise<void> {
  await trackEventWithContext(
    params.userId,
    'project_stewards_removed',
    getProjectStewardsEventProperties(params),
  );
}

/**
 * Track when organizations accept to steward a project
 */
export async function trackProjectStewardshipsAccepted(
  params: ProjectStewardsEventParams,
): Promise<void> {
  await trackEventWithContext(
    params.userId,
    'project_stewardships_accepted',
    getProjectStewardsEventProperties(params),
  );
}

type ProjectFollowEventParams = {
  userId: string;
  projectId: string;
  profileId: string;
};

/**
 * Track when a user follows a project
 */
export async function trackProjectFollowed({
  userId,
  projectId,
  profileId,
}: ProjectFollowEventParams): Promise<void> {
  await trackEventWithContext(userId, 'project_followed', {
    project_id: projectId,
    profile_id: profileId,
  });
}

/**
 * Track when a user stops following a project
 */
export async function trackProjectUnfollowed({
  userId,
  projectId,
  profileId,
}: ProjectFollowEventParams): Promise<void> {
  await trackEventWithContext(userId, 'project_unfollowed', {
    project_id: projectId,
    profile_id: profileId,
  });
}

/**
 * Track when a user posts a top-level update on a project
 */
export async function trackProjectUpdatePosted({
  userId,
  projectId,
  profileId,
  postId,
  authorProfileId,
  attachmentCount,
}: {
  userId: string;
  projectId: string;
  profileId: string;
  postId: string;
  /** The steward organization the update was posted as. */
  authorProfileId: string;
  attachmentCount: number;
}): Promise<void> {
  await trackEventWithContext(userId, 'project_update_posted', {
    project_id: projectId,
    profile_id: profileId,
    post_id: postId,
    author_profile_id: authorProfileId,
    attachment_count: attachmentCount,
  });
}

/**
 * Track when a process admin changes the phases of the process's projects
 */
export async function trackProjectPhasesChanged({
  userId,
  processInstanceId,
  phaseCount,
  addedCount,
  removedCount,
  renamedCount,
  recoloredCount,
}: {
  userId: string;
  processInstanceId: string;
  phaseCount: number;
  addedCount: number;
  removedCount: number;
  renamedCount: number;
  recoloredCount: number;
}): Promise<void> {
  await trackEventWithContext(userId, 'project_phases_changed', {
    process_instance_id: processInstanceId,
    phase_count: phaseCount,
    added_count: addedCount,
    removed_count: removedCount,
    renamed_count: renamedCount,
    recolored_count: recoloredCount,
  });
}

/**
 * Track when a user changes the status of a project
 */
export async function trackProjectStatusChanged({
  userId,
  projectId,
  profileId,
  status,
  previousStatus,
  hasPost,
}: {
  userId: string;
  projectId: string;
  profileId: string;
  status: string;
  previousStatus: string;
  /** Whether an update announced the change. */
  hasPost: boolean;
}): Promise<void> {
  await trackEventWithContext(userId, 'project_status_changed', {
    project_id: projectId,
    profile_id: profileId,
    status,
    previous_status: previousStatus,
    has_post: hasPost,
  });
}
