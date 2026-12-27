import {
  trackEventWithContext,
  trackFundingToggle as trackFundingToggleOriginal,
  trackImageUpload as trackImageUploadOriginal,
  trackManualSelectionSubmitted as trackManualSelectionSubmittedOriginal,
  trackManualTransitionConfirmed as trackManualTransitionConfirmedOriginal,
  trackProposalCommented as trackProposalCommentedOriginal,
  trackProposalFollowed as trackProposalFollowedOriginal,
  trackProposalLiked as trackProposalLikedOriginal,
  trackProjectCreated as trackProjectCreatedOriginal,
  trackProjectDeleted as trackProjectDeletedOriginal,
  trackProjectFollowed as trackProjectFollowedOriginal,
  trackProjectPhasesChanged as trackProjectPhasesChangedOriginal,
  trackProjectStatusChanged as trackProjectStatusChangedOriginal,
  trackProjectStewardsAdded as trackProjectStewardsAddedOriginal,
  trackProjectStewardsRemoved as trackProjectStewardsRemovedOriginal,
  trackProjectStewardshipsAccepted as trackProjectStewardshipsAcceptedOriginal,
  trackProjectUnfollowed as trackProjectUnfollowedOriginal,
  trackProjectUpdatePosted as trackProjectUpdatePostedOriginal,
  trackProjectUpdateCadenceSet as trackProjectUpdateCadenceSetOriginal,
  trackProjectUpdated as trackProjectUpdatedOriginal,
  trackProposalSubmitted as trackProposalSubmittedOriginal,
  trackRelationshipAccepted as trackRelationshipAcceptedOriginal,
  trackRelationshipAdded as trackRelationshipAddedOriginal,
  trackUserPost as trackUserPostOriginal,
} from '@op/analytics';
import type { Project } from '@op/common';

/**
 * Analytics utilities that auto-inject `user.id`. Accepts any ctx with a
 * `user.id` so both auth-tier middlewares can call through.
 */
type AnalyticsContext = { user: { id: string } };

/**
 * Track a proposal being liked with automatic context injection
 */
export const trackProposalLiked = (
  ctx: AnalyticsContext,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
) => {
  return trackProposalLikedOriginal(
    ctx.user.id,
    processId,
    proposalId,
    additionalProps,
  );
};

/**
 * Track a proposal being followed with automatic context injection
 */
export const trackProposalFollowed = (
  ctx: AnalyticsContext,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
) => {
  return trackProposalFollowedOriginal(
    ctx.user.id,
    processId,
    proposalId,
    additionalProps,
  );
};

/**
 * Track a proposal comment with automatic context injection
 */
export const trackProposalCommented = (
  ctx: AnalyticsContext,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
) => {
  return trackProposalCommentedOriginal(
    ctx.user.id,
    processId,
    proposalId,
    additionalProps,
  );
};

/**
 * Track a proposal submission with automatic context injection
 */
export const trackProposalSubmitted = (
  ctx: AnalyticsContext,
  processId: string,
  proposalId: string,
  additionalProps?: Record<string, any>,
) => {
  return trackProposalSubmittedOriginal(
    ctx.user.id,
    processId,
    proposalId,
    additionalProps,
  );
};

/**
 * Track image upload with automatic context injection
 */
export const trackImageUpload = (
  ctx: AnalyticsContext,
  imageType: 'profile' | 'banner',
  isEdit: boolean,
) => {
  return trackImageUploadOriginal(ctx.user.id, imageType, isEdit);
};

/**
 * Track user post with automatic context injection
 */
export const trackUserPost = (
  ctx: AnalyticsContext,
  content: string,
  attachments: Array<{ metadata: { mimetype: string } } | any>,
) => {
  return trackUserPostOriginal(ctx.user.id, content, attachments);
};

/**
 * Track relationship added with automatic context injection
 */
export const trackRelationshipAdded = (
  ctx: AnalyticsContext,
  relationships: string[],
) => {
  return trackRelationshipAddedOriginal(ctx.user.id, relationships);
};

/**
 * Track relationship accepted with automatic context injection
 */
export const trackRelationshipAccepted = (ctx: AnalyticsContext) => {
  return trackRelationshipAcceptedOriginal(ctx.user.id);
};

/**
 * Track funding toggle with automatic context injection
 */
export const trackFundingToggle = (
  organizationContext: { organizationId: string },
  fundingStatus: {
    isOfferingFunds?: boolean;
    isReceivingFunds?: boolean;
  },
) => {
  return trackFundingToggleOriginal(organizationContext, fundingStatus);
};

/**
 * Track manual selection submission with automatic context injection
 */
export const trackManualSelectionSubmitted = (
  ctx: AnalyticsContext,
  processId: string,
  additionalProps?: Record<string, any>,
) => {
  return trackManualSelectionSubmittedOriginal(
    ctx.user.id,
    processId,
    additionalProps,
  );
};

/**
 * Track manual transition confirmed with automatic context injection
 */
export const trackManualTransitionConfirmed = (
  ctx: AnalyticsContext,
  processId: string,
  additionalProps?: Record<string, any>,
) => {
  return trackManualTransitionConfirmedOriginal(
    ctx.user.id,
    processId,
    additionalProps,
  );
};

/**
 * Generic event tracking with automatic context injection
 */
export const trackEvent = (
  ctx: AnalyticsContext,
  event: string,
  properties?: Record<string, any>,
) => {
  return trackEventWithContext(ctx.user.id, event, properties);
};

const getProjectEventParams = (project: Project) => ({
  projectId: project.id,
  profileId: project.profileId,
  processInstanceId: project.processInstanceId ?? undefined,
  hasLocation: project.location !== null,
  hasWebsite: project.website !== null,
});

/**
 * Track a project creation with automatic context injection
 */
export const trackProjectCreated = ({
  ctx,
  project,
  proposalCount,
}: {
  ctx: AnalyticsContext;
  project: Project;
  /** How many proposals the project was made from. 0 from scratch. */
  proposalCount: number;
}) =>
  trackProjectCreatedOriginal({
    userId: ctx.user.id,
    ...getProjectEventParams(project),
    updateCadence: getUpdateCadenceEventParams(project),
    stewardProfileIds: project.stewards.map(({ id }) => id),
    proposalCount,
  });

/**
 * Track a change to how often a project's stewards post an update, with
 * automatic context injection
 */
export const trackProjectUpdateCadenceSet = ({
  ctx,
  project,
}: {
  ctx: AnalyticsContext;
  project: Project;
}) =>
  trackProjectUpdateCadenceSetOriginal({
    userId: ctx.user.id,
    ...getProjectEventParams(project),
    updateCadence: getUpdateCadenceEventParams(project),
    hasUpdateDue: project.nextUpdateDueOn !== null,
  });

const getUpdateCadenceEventParams = ({ updateCadence }: Project) => {
  if (!updateCadence) {
    return { kind: 'none' as const };
  }

  return updateCadence.kind === 'interval'
    ? { kind: updateCadence.kind, months: updateCadence.months }
    : { kind: updateCadence.kind, dateCount: updateCadence.dates.length };
};

/**
 * Track a project update with automatic context injection
 */
export const trackProjectUpdated = ({
  ctx,
  project,
}: {
  ctx: AnalyticsContext;
  project: Project;
}) =>
  trackProjectUpdatedOriginal({
    userId: ctx.user.id,
    ...getProjectEventParams(project),
  });

/**
 * Track a project deletion with automatic context injection
 */
export const trackProjectDeleted = ({
  ctx,
  projectId,
  profileId,
}: {
  ctx: AnalyticsContext;
  projectId: string;
  profileId: string;
}) =>
  trackProjectDeletedOriginal({ userId: ctx.user.id, projectId, profileId });

type ProjectStewardsTrackParams = {
  ctx: AnalyticsContext;
  projectId: string;
  profileId: string;
  stewardProfileIds: string[];
};

/**
 * Track new steward links of a project with automatic context injection
 */
export const trackProjectStewardsAdded = ({
  ctx,
  pendingCount,
  ...params
}: ProjectStewardsTrackParams & { pendingCount: number }) =>
  trackProjectStewardsAddedOriginal({
    userId: ctx.user.id,
    ...params,
    pendingCount,
  });

/**
 * Track removed steward links of a project with automatic context injection
 */
export const trackProjectStewardsRemoved = ({
  ctx,
  ...params
}: ProjectStewardsTrackParams) =>
  trackProjectStewardsRemovedOriginal({ userId: ctx.user.id, ...params });

/**
 * Track accepted steward links of a project with automatic context injection
 */
export const trackProjectStewardshipsAccepted = ({
  ctx,
  ...params
}: ProjectStewardsTrackParams) =>
  trackProjectStewardshipsAcceptedOriginal({ userId: ctx.user.id, ...params });

/**
 * Track a project follow with automatic context injection
 */
export const trackProjectFollowed = ({
  ctx,
  projectId,
  profileId,
}: {
  ctx: AnalyticsContext;
  projectId: string;
  profileId: string;
}) =>
  trackProjectFollowedOriginal({ userId: ctx.user.id, projectId, profileId });

/**
 * Track a project unfollow with automatic context injection
 */
export const trackProjectUnfollowed = ({
  ctx,
  projectId,
  profileId,
}: {
  ctx: AnalyticsContext;
  projectId: string;
  profileId: string;
}) =>
  trackProjectUnfollowedOriginal({ userId: ctx.user.id, projectId, profileId });

/**
 * Track a top-level project update post with automatic context injection
 */
export const trackProjectUpdatePosted = ({
  ctx,
  projectId,
  profileId,
  postId,
  authorProfileId,
  attachmentCount,
}: {
  ctx: AnalyticsContext;
  projectId: string;
  profileId: string;
  postId: string;
  authorProfileId: string;
  attachmentCount: number;
}) =>
  trackProjectUpdatePostedOriginal({
    userId: ctx.user.id,
    projectId,
    profileId,
    postId,
    authorProfileId,
    attachmentCount,
  });

/**
 * Track a change to a process's project phases with automatic context injection
 */
export const trackProjectPhasesChanged = ({
  ctx,
  ...params
}: {
  ctx: AnalyticsContext;
  processInstanceId: string;
  phaseCount: number;
  addedCount: number;
  removedCount: number;
  renamedCount: number;
  recoloredCount: number;
}) => trackProjectPhasesChangedOriginal({ userId: ctx.user.id, ...params });

/**
 * Track a project status change with automatic context injection
 */
export const trackProjectStatusChanged = ({
  ctx,
  ...params
}: {
  ctx: AnalyticsContext;
  projectId: string;
  profileId: string;
  status: string;
  previousStatus: string;
  hasPost: boolean;
}) => trackProjectStatusChangedOriginal({ userId: ctx.user.id, ...params });
