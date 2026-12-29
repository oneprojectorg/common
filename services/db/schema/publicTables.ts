// Public tables are included in migrations
export { accessRoles, type AccessRole } from './tables/access.sql';
export {
  accessRolePermissionsOnAccessZones,
  accessRolePermissionsOnAccessZonesRelations,
  accessRolesRelations,
  accessZones,
  accessZonesRelations,
} from './tables/accessZones.sql';
export {
  individuals,
  individualsRelations,
  individualsTerms,
  individualsTermsRelations,
} from './tables/individuals.sql';
export { links, linksRelations, linkTypeEnum } from './tables/links.sql';
export {
  organizations,
  organizationsRelations,
  organizationsStrategies, // reconsider these tables as possible graphs and edges
  organizationsStrategiesRelations,
  organizationsTerms,
  organizationsTermsRelations,
  organizationsWhereWeWork,
  organizationsWhereWeWorkRelations,
  orgTypeEnum,
} from './tables/organizations.sql';
export type { Organization } from './tables/organizations.sql';
export {
  organizationUsers,
  organizationUsersRelations,
  organizationUserToAccessRoles,
  organizationUserToAccessRolesRelations,
  type OrganizationUser,
} from './tables/organizationUsers.sql';

export {
  profileUsers,
  profileUsersRelations,
  profileUserToAccessRoles,
  profileUserToAccessRolesRelations,
} from './tables/profileUsers.sql';
export type { ProfileUser } from './tables/profileUsers.sql';

export {
  profileUserPermissionsOnAccessZones,
  type ProfileUserPermissionOnAccessZone,
} from './tables/profileUserPermissions.sql';

export {
  profileInvites,
  profileInvitesRelations,
} from './tables/profileInvites.sql';
export type {
  ProfileInvite,
  ProfileInviteMetadata,
} from './tables/profileInvites.sql';

export {
  posts,
  postsRelations,
  postsToOrganizations,
  postsToOrganizationsRelations,
  postsToProfiles,
  postsToProfilesRelations,
} from './tables/posts.sql';
export type {
  Post,
  PostToOrganization,
  PostToProfile,
} from './tables/posts.sql';

export {
  postReactions,
  postReactionsRelations,
} from './tables/postReactions.sql';

export { attachments, attachmentsRelations } from './tables/attachments.sql';

export { customForms } from './tables/customForms.sql';
export type { CustomForm } from './tables/customForms.sql';
export { customFormSubmissions } from './tables/customFormSubmissions.sql';
export type { CustomFormSubmission } from './tables/customFormSubmissions.sql';

export { resourceCollections } from './tables/resourceCollections.sql';
export type { ResourceCollection } from './tables/resourceCollections.sql';

export { resourceCollectionItems } from './tables/resourceCollectionItems.sql';
export type { ResourceCollectionItem } from './tables/resourceCollectionItems.sql';

export { resourceCollectionProfiles } from './tables/resourceCollectionProfiles.sql';
export type { ResourceCollectionProfile } from './tables/resourceCollectionProfiles.sql';

export { RESOURCE_TYPES, resources } from './tables/resources.sql';
export type { Resource, ResourceType } from './tables/resources.sql';

export {
  taxonomies,
  taxonomiesRelations,
  taxonomyTerms,
  taxonomyTermsRelations,
} from './tables/taxonomies.sql';

export {
  allowList,
  allowListRelations,
  type AllowList,
} from './tables/allowList.sql';
export { EntityType, entityTypeEnum } from './tables/entities.sql';
export {
  JoinProfileRequestStatus,
  joinProfileRequests,
  joinProfileRequestsRelations,
  joinProfileRequestsStatusEnum,
  type JoinProfileRequest,
} from './tables/joinProfileRequests.sql';
export { locations } from './tables/locations.sql';
export {
  profiles,
  profilesLocations,
  profilesRelations,
} from './tables/profiles.sql';
export type { Profile } from './tables/profiles.sql';
export { projects } from './tables/projects.sql';
export {
  organizationRelationships,
  organizationRelationshipsRelations,
  profileRelationships,
  profileRelationshipsRelations,
  ProfileRelationshipType,
  profileRelationshipTypeEnum,
} from './tables/relationships.sql';
export {
  notificationCategories,
  users,
  usersRelations,
} from './tables/users.sql';
export type {
  CommonUser,
  NotificationCategory,
  NotificationChannel,
  StoredNotificationPreferences,
} from './tables/users.sql';
export { usersUsedStorage } from './tables/usersUsedStorage.sql';

// Decision system tables
export {
  decisionProcesses,
  decisionProcessesRelations,
} from './tables/decisionProcesses.sql';
export type { DecisionProcess } from './tables/decisionProcesses.sql';

export {
  processInstances,
  processInstancesRelations,
  ProcessStatus,
  processStatusEnum,
} from './tables/processInstances.sql';
export type { ProcessInstance } from './tables/processInstances.sql';
export { processPhases } from './tables/processPhases.sql';
export type { ProcessPhase } from './tables/processPhases.sql';

export {
  proposalCategories,
  proposalCategoriesRelations,
  proposals,
  proposalsRelations,
  ProposalStatus,
  proposalStatusEnum,
} from './tables/proposals.sql';
export type { Proposal, ProposalCategory } from './tables/proposals.sql';

export { formSchemas } from './tables/formSchemas.sql';
export type { FormSchema } from './tables/formSchemas.sql';
export {
  ProcessPhaseFormSchemaType,
  processPhaseFormSchemaTypeEnum,
  processPhaseFormSchemas,
} from './tables/processPhaseFormSchemas.sql';
export type { ProcessPhaseFormSchema } from './tables/processPhaseFormSchemas.sql';

export {
  proposalRelationships,
  ProposalRelationshipType,
  proposalRelationshipTypeEnum,
} from './tables/proposalRelationships.sql';
export type { ProposalRelationship } from './tables/proposalRelationships.sql';

export { decisionBoundaries } from './tables/decisionBoundaries.sql';
export type { DecisionBoundary } from './tables/decisionBoundaries.sql';

export { Visibility, visibilityEnum } from './tables/visibility.sql';

export {
  ModerationFlagStatus,
  moderationFlagStatusEnum,
  moderationFlags,
  ModerationItemType,
  moderationItemTypeEnum,
  ModerationSource,
  moderationSourceEnum,
} from './tables/moderationFlags.sql';
export type { ModerationFlag } from './tables/moderationFlags.sql';

export {
  ModerationSubmissionVerdict,
  moderationSubmissionVerdictEnum,
  moderationSubmissions,
} from './tables/moderationSubmissions.sql';
export type { ModerationSubmission } from './tables/moderationSubmissions.sql';

export {
  proposalHistory,
  proposalHistoryRelations,
} from './tables/proposalHistory.sql';
export type { ProposalHistory } from './tables/proposalHistory.sql';

export {
  proposalAttachments,
  proposalAttachmentsRelations,
} from './tables/proposalAttachments.sql';

export {
  ProposalReviewAssignmentStatus,
  ProposalReviewRequestState,
  ProposalReviewState,
  proposalReviewAssignmentStatusEnum,
  proposalReviewAssignments,
  proposalReviewRequestStateEnum,
  proposalReviewRequests,
  proposalReviewStateEnum,
  proposalReviews,
} from './tables/proposalReviews.sql';
export type {
  ProposalReview,
  ProposalReviewAssignment,
  ProposalReviewRequest,
} from './tables/proposalReviews.sql';
export { categoryReviewers } from './tables/categoryReviewers.sql';
export type { CategoryReviewer } from './tables/categoryReviewers.sql';
export { decisionPhoneNumbers } from './tables/decisionPhoneNumbers.sql';
export type { DecisionPhoneNumber } from './tables/decisionPhoneNumbers.sql';
export { decisionChatSessions } from './tables/decisionChatSessions.sql';
export type { DecisionChatSession } from './tables/decisionChatSessions.sql';
export { decisionVoterEnrolments } from './tables/decisionVoterEnrolments.sql';
export type { DecisionVoterEnrolment } from './tables/decisionVoterEnrolments.sql';
export { decisionExternalBallotBatches } from './tables/decisionExternalBallotBatches.sql';
export { decisionExternalBallotImports } from './tables/decisionExternalBallotImports.sql';
export type {
  ExternalBallotImport,
  NewExternalBallotImport,
} from './tables/decisionExternalBallotImports.sql';
export {
  EXTERNAL_BALLOT_ASIDE_REASONS,
  EXTERNAL_BALLOT_SCAN_STATUSES,
  decisionExternalBallotScans,
} from './tables/decisionExternalBallotScans.sql';
export type {
  ExternalBallotAsideReason,
  ExternalBallotReading,
  ExternalBallotReview,
  ExternalBallotScan,
  ExternalBallotScanStatus,
  NewExternalBallotScan,
} from './tables/decisionExternalBallotScans.sql';
export type {
  ExternalBallotBatch,
  ExternalBallotBatchSnapshot,
} from './tables/decisionExternalBallotBatches.sql';
export { decisionsVoteDrafts } from './tables/decisions_vote_drafts.sql';
export type { DecisionsVoteDraft } from './tables/decisions_vote_drafts.sql';
export { decisionsVoteDraftProposals } from './tables/decisions_vote_draft_proposals.sql';
export type { DecisionsVoteDraftProposal } from './tables/decisions_vote_draft_proposals.sql';

export {
  VOTE_SOURCES,
  decisionsVoteSubmissions,
  decisionsVoteSubmissionsRelations,
} from './tables/decisions_vote_submissions.sql';
export type {
  DecisionVoteSubmission,
  VoteData,
  VoteSource,
} from './tables/decisions_vote_submissions.sql';

export {
  decisionsVoteProposals,
  decisionsVoteProposalsRelations,
} from './tables/decisions_vote_proposals.sql';
export type { DecisionVoteProposal } from './tables/decisions_vote_proposals.sql';

export {
  decisionProcessSurveyResponses,
  decisionProcessSurveySubmitters,
} from './tables/processSurveyResponses.sql';
export type {
  DecisionProcessSurveyResponse,
  DecisionProcessSurveySubmitter,
} from './tables/processSurveyResponses.sql';

export {
  stateTransitionHistory,
  stateTransitionHistoryRelations,
} from './tables/stateTransitionHistory.sql';
export type { StateTransitionHistory } from './tables/stateTransitionHistory.sql';

export { decisionTransitionProposals } from './tables/decisionTransitionProposals.sql';
export type { DecisionTransitionProposal } from './tables/decisionTransitionProposals.sql';

export {
  decisionProcessTransitions,
  decisionProcessTransitionsRelations,
} from './tables/processTransitions.sql';
export type { DecisionProcessTransition } from './tables/processTransitions.sql';

export {
  decisionProcessResults,
  decisionProcessResultsRelations,
} from './tables/decisionProcessResults.sql';
export type { DecisionProcessResult } from './tables/decisionProcessResults.sql';

export {
  decisionProcessResultSelections,
  decisionProcessResultSelectionsRelations,
} from './tables/decisionProcessResultSelections.sql';
export type { DecisionProcessResultSelection } from './tables/decisionProcessResultSelections.sql';

export type { ObjectsInStorage } from './tables/storage.sql';

// Module activation tables
export {
  modules,
  modulesRelations,
  profileModules,
  profileModulesRelations,
} from './tables/modules.sql';
export type { Module, ProfileModule } from './tables/modules.sql';

// Translation cache
export {
  contentTranslations,
  type ContentTranslation,
} from './tables/contentTranslations.sql';

export { eventOutbox } from './tables/eventOutbox.sql';
export type { EventOutbox, NewEventOutbox } from './tables/eventOutbox.sql';
export { activities } from './tables/activities.sql';
export type { Activity, NewActivity } from './tables/activities.sql';
export { notifications } from './tables/notifications.sql';
export type { NewNotification, Notification } from './tables/notifications.sql';
export { notificationDeliveries } from './tables/notificationDeliveries.sql';
export type {
  NewNotificationDelivery,
  NotificationDelivery,
} from './tables/notificationDeliveries.sql';
