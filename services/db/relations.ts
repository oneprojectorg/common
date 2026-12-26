/**
 * Drizzle Relations v2 definitions
 *
 * Single source of truth for v2 relational query relations.
 * Relations are defined here using `defineRelations`.
 *
 * Note: v1 relations still exist in individual *.sql.ts files for `db._query`.
 * This file is for the new `db.query` API.
 *
 * @see https://orm.drizzle.team/docs/relations-v1-v2
 */
import { defineRelations } from 'drizzle-orm';

import * as schema from './schema';

export const relations = defineRelations(schema, (r) => ({
  /**
   * Proposal relations
   *
   * processInstanceId, submittedByProfileId, and profileId are NOT NULL,
   * so we mark them as optional: false.
   */
  proposals: {
    processInstance: r.one.processInstances({
      from: r.proposals.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    submittedBy: r.one.profiles({
      from: r.proposals.submittedByProfileId,
      to: r.profiles.id,
      alias: 'proposal_submittedBy',
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.proposals.profileId,
      to: r.profiles.id,
      alias: 'proposal_profile',
      optional: false,
    }),
    attachments: r.many.proposalAttachments({
      from: r.proposals.id,
      to: r.proposalAttachments.proposalId,
    }),
    reviewAssignments: r.many.proposalReviewAssignments({
      from: r.proposals.id,
      to: r.proposalReviewAssignments.proposalId,
    }),
    transitionProposals: r.many.decisionTransitionProposals({
      from: r.proposals.id,
      to: r.decisionTransitionProposals.proposalId,
    }),
  },

  /**
   * Proposal relationship relations
   *
   * Directed edges between two proposals. Both ids are NOT NULL and carry a
   * composite FK, so we mark them as optional: false.
   */
  proposalRelationships: {
    sourceProposal: r.one.proposals({
      from: r.proposalRelationships.sourceProposalId,
      to: r.proposals.id,
      alias: 'proposalRelationship_sourceProposal',
      optional: false,
    }),
    targetProposal: r.one.proposals({
      from: r.proposalRelationships.targetProposalId,
      to: r.proposals.id,
      alias: 'proposalRelationship_targetProposal',
      optional: false,
    }),
  },

  /**
   * Proposal Categories relations (junction table)
   *
   * proposalId is NOT NULL, so we mark the relation as optional: false.
   */
  proposalCategories: {
    proposal: r.one.proposals({
      from: r.proposalCategories.proposalId,
      to: r.proposals.id,
      optional: false,
    }),
  },

  /**
   * Decision Transition Proposals relations (junction table)
   *
   * Links state transitions to the proposals that were active at that point.
   */
  decisionTransitionProposals: {
    transitionHistory: r.one.stateTransitionHistory({
      from: r.decisionTransitionProposals.transitionHistoryId,
      to: r.stateTransitionHistory.id,
      optional: false,
    }),
    proposal: r.one.proposals({
      from: r.decisionTransitionProposals.proposalId,
      to: r.proposals.id,
      optional: false,
    }),
    proposalHistorySnapshot: r.one.proposalHistory({
      from: r.decisionTransitionProposals.proposalHistoryId,
      to: r.proposalHistory.historyId,
      optional: false,
    }),
  },

  /**
   * State Transition History relations
   */
  stateTransitionHistory: {
    processInstance: r.one.processInstances({
      from: r.stateTransitionHistory.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    triggeredBy: r.one.profiles({
      from: r.stateTransitionHistory.triggeredByProfileId,
      to: r.profiles.id,
      alias: 'stateTransitionHistory_triggeredBy',
    }),
    transitionProposals: r.many.decisionTransitionProposals({
      from: r.stateTransitionHistory.id,
      to: r.decisionTransitionProposals.transitionHistoryId,
    }),
  },

  /**
   * Proposal History relations
   */
  proposalHistory: {
    proposal: r.one.proposals({
      from: r.proposalHistory.id,
      to: r.proposals.id,
      optional: false,
    }),
    processInstance: r.one.processInstances({
      from: r.proposalHistory.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    submittedBy: r.one.profiles({
      from: r.proposalHistory.submittedByProfileId,
      to: r.profiles.id,
      alias: 'proposalHistory_submittedBy',
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.proposalHistory.profileId,
      to: r.profiles.id,
      alias: 'proposalHistory_profile',
      optional: false,
    }),
    lastEditedBy: r.one.profiles({
      from: r.proposalHistory.lastEditedByProfileId,
      to: r.profiles.id,
      alias: 'proposalHistory_lastEditedBy',
    }),
    assignedByReviewAssignments: r.many.proposalReviewAssignments({
      from: r.proposalHistory.historyId,
      to: r.proposalReviewAssignments.assignedProposalHistoryId,
    }),
    requestedByReviewRequests: r.many.proposalReviewRequests({
      from: r.proposalHistory.historyId,
      to: r.proposalReviewRequests.requestedProposalHistoryId,
    }),
    respondedByReviewRequests: r.many.proposalReviewRequests({
      from: r.proposalHistory.historyId,
      to: r.proposalReviewRequests.respondedProposalHistoryId,
    }),
  },

  /**
   * Custom Form relations
   */
  customForms: {
    profile: r.one.profiles({
      from: r.customForms.profileId,
      to: r.profiles.id,
      alias: 'customForm_profile',
      optional: false,
    }),
    submissions: r.many.customFormSubmissions({
      from: r.customForms.id,
      to: r.customFormSubmissions.customFormId,
    }),
  },

  /**
   * Custom Form Submission relations
   *
   * `profile` is the target entity's profile (e.g. the proposal's
   * `profileId`) paired with `entityType` to resolve what the submission is
   * attached to.
   */
  customFormSubmissions: {
    customForm: r.one.customForms({
      from: r.customFormSubmissions.customFormId,
      to: r.customForms.id,
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.customFormSubmissions.profileId,
      to: r.profiles.id,
      alias: 'customFormSubmission_profile',
      optional: false,
    }),
  },

  /**
   * Proposal Attachment relations (join table)
   *
   * Links proposals to their attachments with uploader info.
   */
  proposalAttachments: {
    attachment: r.one.attachments({
      from: r.proposalAttachments.attachmentId,
      to: r.attachments.id,
      optional: false,
    }),
  },

  /**
   * Attachment relations
   */
  attachments: {
    storageObject: r.one.objectsInStorage({
      from: r.attachments.storageObjectId,
      to: r.objectsInStorage.id,
      optional: false,
    }),
    post: r.one.posts({
      from: r.attachments.postId,
      to: r.posts.id,
    }),
  },

  /**
   * Post relations
   *
   * profileId is nullable in the schema. parentPostId is also nullable
   * (top-level posts have no parent). The self-referential parent/children
   * relations share an alias so v2 can pair them as inverses.
   */
  posts: {
    profile: r.one.profiles({
      from: r.posts.profileId,
      to: r.profiles.id,
    }),
    parentPost: r.one.posts({
      from: r.posts.parentPostId,
      to: r.posts.id,
      alias: 'post_parent_child',
    }),
    childPosts: r.many.posts({
      from: r.posts.id,
      to: r.posts.parentPostId,
      alias: 'post_parent_child',
    }),
    attachments: r.many.attachments({
      from: r.posts.id,
      to: r.attachments.postId,
    }),
    reactions: r.many.postReactions({
      from: r.posts.id,
      to: r.postReactions.postId,
    }),
    postsToProfiles: r.many.postsToProfiles({
      from: r.posts.id,
      to: r.postsToProfiles.postId,
    }),
    postsToOrganizations: r.many.postsToOrganizations({
      from: r.posts.id,
      to: r.postsToOrganizations.postId,
    }),
  },

  /**
   * Posts-to-profiles join relations
   */
  postsToProfiles: {
    post: r.one.posts({
      from: r.postsToProfiles.postId,
      to: r.posts.id,
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.postsToProfiles.profileId,
      to: r.profiles.id,
      optional: false,
    }),
  },

  /**
   * Posts-to-organizations join relations
   */
  postsToOrganizations: {
    post: r.one.posts({
      from: r.postsToOrganizations.postId,
      to: r.posts.id,
      optional: false,
    }),
    organization: r.one.organizations({
      from: r.postsToOrganizations.organizationId,
      to: r.organizations.id,
      optional: false,
    }),
  },

  /**
   * Post reaction relations
   */
  postReactions: {
    post: r.one.posts({
      from: r.postReactions.postId,
      to: r.posts.id,
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.postReactions.profileId,
      to: r.profiles.id,
      optional: false,
    }),
  },

  /**
   * Profile relations
   *
   * avatarImageId and headerImageId are nullable.
   */
  profiles: {
    avatarImage: r.one.objectsInStorage({
      from: r.profiles.avatarImageId,
      to: r.objectsInStorage.id,
    }),
    headerImage: r.one.objectsInStorage({
      from: r.profiles.headerImageId,
      to: r.objectsInStorage.id,
    }),
    processInstance: r.one.processInstances({
      from: r.profiles.id,
      to: r.processInstances.profileId,
    }),
    organization: r.one.organizations({
      from: r.profiles.id,
      to: r.organizations.profileId,
    }),
    profileUsers: r.many.profileUsers({
      from: r.profiles.id,
      to: r.profileUsers.profileId,
    }),
    /** `users.profileId` is not unique, so a query orders this (`withAccountContact`). */
    account: r.one.users({
      from: r.profiles.id,
      to: r.users.profileId,
      alias: 'user_profile',
    }),
    reviewerAssignments: r.many.proposalReviewAssignments({
      from: r.profiles.id,
      to: r.proposalReviewAssignments.reviewerProfileId,
    }),
    reviewerCategoryScopes: r.many.categoryReviewers({
      from: r.profiles.id,
      to: r.categoryReviewers.reviewerProfileId,
    }),
    locations: r.many.profilesLocations({
      from: r.profiles.id,
      to: r.profilesLocations.profileId,
    }),
    project: r.one.projects({
      from: r.profiles.id,
      to: r.projects.profileId,
    }),
  },

  /**
   * Project relations
   *
   * profileId is NOT NULL; processInstanceId is null for a project that
   * started from scratch.
   */
  projects: {
    profile: r.one.profiles({
      from: r.projects.profileId,
      to: r.profiles.id,
      optional: false,
    }),
    processInstance: r.one.processInstances({
      from: r.projects.processInstanceId,
      to: r.processInstances.id,
    }),
    // A removed link stays as history only, so it is not a steward.
    stewards: r.many.profileStewards({
      from: r.projects.profileId,
      to: r.profileStewards.profileId,
      where: { deletedAt: { isNull: true } },
    }),
    createdByProfile: r.one.profiles({
      from: r.projects.createdByProfileId,
      to: r.profiles.id,
      alias: 'project_createdByProfile',
    }),
    proposalLinks: r.many.projectProposals({
      from: r.projects.id,
      to: r.projectProposals.projectId,
    }),
  },

  /** Project proposal links: the proposals a project was made from. */
  projectProposals: {
    project: r.one.projects({
      from: r.projectProposals.projectId,
      to: r.projects.id,
      optional: false,
    }),
    proposal: r.one.proposals({
      from: r.projectProposals.proposalId,
      to: r.proposals.id,
      optional: false,
    }),
  },

  /**
   * Profile steward relations
   *
   * Every id points at `profiles`, so each relation has an alias.
   */
  profileStewards: {
    profile: r.one.profiles({
      from: r.profileStewards.profileId,
      to: r.profiles.id,
      alias: 'profileSteward_profile',
      optional: false,
    }),
    stewardProfile: r.one.profiles({
      from: r.profileStewards.stewardProfileId,
      to: r.profiles.id,
      alias: 'profileSteward_stewardProfile',
      optional: false,
    }),
    createdByProfile: r.one.profiles({
      from: r.profileStewards.createdByProfileId,
      to: r.profiles.id,
      alias: 'profileSteward_createdByProfile',
    }),
    acceptedByProfile: r.one.profiles({
      from: r.profileStewards.acceptedByProfileId,
      to: r.profiles.id,
      alias: 'profileSteward_acceptedByProfile',
    }),
  },

  /**
   * Profile status update relations
   *
   * `profileId` and `createdByProfileId` both point at `profiles`, so each
   * relation has an alias.
   */
  profileStatusUpdates: {
    profile: r.one.profiles({
      from: r.profileStatusUpdates.profileId,
      to: r.profiles.id,
      alias: 'profileStatusUpdate_profile',
      optional: false,
    }),
    post: r.one.posts({
      from: r.profileStatusUpdates.postId,
      to: r.posts.id,
    }),
    createdByProfile: r.one.profiles({
      from: r.profileStatusUpdates.createdByProfileId,
      to: r.profiles.id,
      alias: 'profileStatusUpdate_createdByProfile',
    }),
  },

  /**
   * Profiles locations relations (join table)
   */
  profilesLocations: {
    profile: r.one.profiles({
      from: r.profilesLocations.profileId,
      to: r.profiles.id,
      optional: false,
    }),
    location: r.one.locations({
      from: r.profilesLocations.locationId,
      to: r.locations.id,
      optional: false,
    }),
  },

  /**
   * Process instance relations
   *
   * stewardProfileId and processId are nullable.
   */
  processInstances: {
    phoneNumbers: r.many.decisionPhoneNumbers({
      from: r.processInstances.id,
      to: r.decisionPhoneNumbers.processInstanceId,
    }),
    voterEnrolments: r.many.decisionVoterEnrolments({
      from: r.processInstances.id,
      to: r.decisionVoterEnrolments.processInstanceId,
    }),
    voteDrafts: r.many.decisionsVoteDrafts({
      from: r.processInstances.id,
      to: r.decisionsVoteDrafts.processInstanceId,
    }),
    externalBallotBatches: r.many.decisionExternalBallotBatches({
      from: r.processInstances.id,
      to: r.decisionExternalBallotBatches.processInstanceId,
    }),
    chatSessions: r.many.decisionChatSessions({
      from: r.processInstances.id,
      to: r.decisionChatSessions.processInstanceId,
    }),
    process: r.one.decisionProcesses({
      from: r.processInstances.processId,
      to: r.decisionProcesses.id,
      optional: true,
    }),
    profile: r.one.profiles({
      from: r.processInstances.profileId,
      to: r.profiles.id,
      alias: 'processInstance_profile',
    }),
    owner: r.one.profiles({
      from: r.processInstances.ownerProfileId,
      to: r.profiles.id,
      alias: 'processInstance_owner',
      optional: false,
    }),
    steward: r.one.profiles({
      from: r.processInstances.stewardProfileId,
      to: r.profiles.id,
      alias: 'processInstance_steward',
    }),
    proposals: r.many.proposals({
      from: r.processInstances.id,
      to: r.proposals.processInstanceId,
    }),
    reviewAssignments: r.many.proposalReviewAssignments({
      from: r.processInstances.id,
      to: r.proposalReviewAssignments.processInstanceId,
    }),
    categoryReviewers: r.many.categoryReviewers({
      from: r.processInstances.id,
      to: r.categoryReviewers.processInstanceId,
    }),
    phases: r.many.processPhases({
      from: r.processInstances.id,
      to: r.processPhases.processInstanceId,
    }),
    surveyResponses: r.many.decisionProcessSurveyResponses({
      from: r.processInstances.id,
      to: r.decisionProcessSurveyResponses.processInstanceId,
    }),
    surveySubmitters: r.many.decisionProcessSurveySubmitters({
      from: r.processInstances.id,
      to: r.decisionProcessSurveySubmitters.processInstanceId,
    }),
  },

  processPhases: {
    processInstance: r.one.processInstances({
      from: r.processPhases.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.processPhases.profileId,
      to: r.profiles.id,
      alias: 'processPhase_profile',
      optional: false,
    }),
    outgoingTransitions: r.many.decisionProcessTransitions({
      from: r.processPhases.id,
      to: r.decisionProcessTransitions.fromPhaseId,
      alias: 'decisionProcessTransition_fromPhase',
    }),
    incomingTransitions: r.many.decisionProcessTransitions({
      from: r.processPhases.id,
      to: r.decisionProcessTransitions.toPhaseId,
      alias: 'decisionProcessTransition_toPhase',
    }),
    formSchemas: r.many.processPhaseFormSchemas({
      from: r.processPhases.id,
      to: r.processPhaseFormSchemas.processPhaseId,
    }),
  },

  processPhaseFormSchemas: {
    processPhase: r.one.processPhases({
      from: r.processPhaseFormSchemas.processPhaseId,
      to: r.processPhases.id,
      optional: false,
    }),
    formSchema: r.one.formSchemas({
      from: r.processPhaseFormSchemas.formSchemaId,
      to: r.formSchemas.id,
      optional: false,
    }),
  },

  /**
   * Decision process transition relations
   *
   * fromPhaseId and toPhaseId are nullable.
   */
  decisionProcessTransitions: {
    fromPhase: r.one.processPhases({
      from: r.decisionProcessTransitions.fromPhaseId,
      to: r.processPhases.id,
      alias: 'decisionProcessTransition_fromPhase',
    }),
    toPhase: r.one.processPhases({
      from: r.decisionProcessTransitions.toPhaseId,
      to: r.processPhases.id,
      alias: 'decisionProcessTransition_toPhase',
    }),
  },

  decisionsVoteSubmissions: {
    processInstance: r.one.processInstances({
      from: r.decisionsVoteSubmissions.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    submittedBy: r.one.profiles({
      from: r.decisionsVoteSubmissions.submittedByProfileId,
      to: r.profiles.id,
      alias: 'decisionsVoteSubmission_submittedBy',
      optional: false,
    }),
    voteProposals: r.many.decisionsVoteProposals({
      from: r.decisionsVoteSubmissions.id,
      to: r.decisionsVoteProposals.voteSubmissionId,
    }),
  },

  decisionsVoteProposals: {
    voteSubmission: r.one.decisionsVoteSubmissions({
      from: r.decisionsVoteProposals.voteSubmissionId,
      to: r.decisionsVoteSubmissions.id,
      optional: false,
    }),
    proposal: r.one.proposals({
      from: r.decisionsVoteProposals.proposalId,
      to: r.proposals.id,
      alias: 'decisionsVoteProposal_proposal',
      optional: false,
    }),
  },

  /**
   * Process survey response relations. Intentionally has no submitter
   * relation so responses cannot be joined back to a profile.
   */
  decisionProcessSurveyResponses: {
    processInstance: r.one.processInstances({
      from: r.decisionProcessSurveyResponses.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
  },

  /**
   * Process survey submitter relations. Tracks who has submitted without
   * linking to the response data.
   */
  decisionProcessSurveySubmitters: {
    processInstance: r.one.processInstances({
      from: r.decisionProcessSurveySubmitters.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    submittedBy: r.one.profiles({
      from: r.decisionProcessSurveySubmitters.submittedByProfileId,
      to: r.profiles.id,
      alias: 'decisionProcessSurveySubmitter_submittedBy',
      optional: false,
    }),
  },

  /**
   * Proposal review assignment relations.
   */
  proposalReviewAssignments: {
    processInstance: r.one.processInstances({
      from: r.proposalReviewAssignments.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    proposal: r.one.proposals({
      from: r.proposalReviewAssignments.proposalId,
      to: r.proposals.id,
      optional: false,
    }),
    assignedProposalHistory: r.one.proposalHistory({
      from: r.proposalReviewAssignments.assignedProposalHistoryId,
      to: r.proposalHistory.historyId,
      alias: 'proposalReviewAssignment_assignedHistory',
    }),
    reviewer: r.one.profiles({
      from: r.proposalReviewAssignments.reviewerProfileId,
      to: r.profiles.id,
      alias: 'proposalReviewAssignment_reviewer',
      optional: false,
    }),
    requests: r.many.proposalReviewRequests({
      from: r.proposalReviewAssignments.id,
      to: r.proposalReviewRequests.assignmentId,
    }),
    reviews: r.many.proposalReviews({
      from: r.proposalReviewAssignments.id,
      to: r.proposalReviews.assignmentId,
    }),
  },

  /**
   * Proposal review request relations.
   */
  proposalReviewRequests: {
    assignment: r.one.proposalReviewAssignments({
      from: r.proposalReviewRequests.assignmentId,
      to: r.proposalReviewAssignments.id,
      optional: false,
    }),
    requestedProposalHistory: r.one.proposalHistory({
      from: r.proposalReviewRequests.requestedProposalHistoryId,
      to: r.proposalHistory.historyId,
    }),
    respondedProposalHistory: r.one.proposalHistory({
      from: r.proposalReviewRequests.respondedProposalHistoryId,
      to: r.proposalHistory.historyId,
    }),
  },

  /**
   * Proposal review relations.
   */
  proposalReviews: {
    assignment: r.one.proposalReviewAssignments({
      from: r.proposalReviews.assignmentId,
      to: r.proposalReviewAssignments.id,
      optional: false,
    }),
    formSchema: r.one.formSchemas({
      from: r.proposalReviews.formSchemaId,
      to: r.formSchemas.id,
    }),
  },

  // Category reviewer scope relations (all FKs NOT NULL).
  categoryReviewers: {
    processInstance: r.one.processInstances({
      from: r.categoryReviewers.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    // @ts-expect-error - taxonomyTerms self-referential parentId breaks inference
    term: r.one.taxonomyTerms({
      from: r.categoryReviewers.taxonomyTermId,
      // @ts-expect-error - see above
      to: r.taxonomyTerms.id,
      optional: false,
    }),
    reviewer: r.one.profiles({
      from: r.categoryReviewers.reviewerProfileId,
      to: r.profiles.id,
      alias: 'categoryReviewer_reviewer',
      optional: false,
    }),
  },

  decisionPhoneNumbers: {
    processInstance: r.one.processInstances({
      from: r.decisionPhoneNumbers.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
  },

  decisionChatSessions: {
    processInstance: r.one.processInstances({
      from: r.decisionChatSessions.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.decisionChatSessions.profileId,
      to: r.profiles.id,
      optional: false,
    }),
    phoneNumber: r.one.decisionPhoneNumbers({
      from: r.decisionChatSessions.phoneNumberId,
      to: r.decisionPhoneNumbers.id,
      optional: true,
    }),
  },

  decisionVoterEnrolments: {
    processInstance: r.one.processInstances({
      from: r.decisionVoterEnrolments.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.decisionVoterEnrolments.profileId,
      to: r.profiles.id,
      optional: false,
    }),
    // @ts-expect-error - taxonomyTerms self-referential parentId breaks inference
    taxonomyTerm: r.one.taxonomyTerms({
      from: r.decisionVoterEnrolments.taxonomyTermId,
      // @ts-expect-error - see above
      to: r.taxonomyTerms.id,
      optional: true,
    }),
  },

  decisionExternalBallotBatches: {
    processInstance: r.one.processInstances({
      from: r.decisionExternalBallotBatches.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    // @ts-expect-error - taxonomyTerms self-referential parentId breaks inference
    taxonomyTerm: r.one.taxonomyTerms({
      from: r.decisionExternalBallotBatches.taxonomyTermId,
      // @ts-expect-error - see above
      to: r.taxonomyTerms.id,
      optional: true,
    }),
    issuedBy: r.one.profiles({
      from: r.decisionExternalBallotBatches.issuedByProfileId,
      to: r.profiles.id,
      alias: 'decisionExternalBallotBatch_issuedBy',
      optional: true,
    }),
  },

  decisionsVoteDrafts: {
    processInstance: r.one.processInstances({
      from: r.decisionsVoteDrafts.processInstanceId,
      to: r.processInstances.id,
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.decisionsVoteDrafts.profileId,
      to: r.profiles.id,
      optional: false,
    }),
    draftProposals: r.many.decisionsVoteDraftProposals({
      from: r.decisionsVoteDrafts.id,
      to: r.decisionsVoteDraftProposals.voteDraftId,
    }),
  },

  decisionsVoteDraftProposals: {
    voteDraft: r.one.decisionsVoteDrafts({
      from: r.decisionsVoteDraftProposals.voteDraftId,
      to: r.decisionsVoteDrafts.id,
      optional: false,
    }),
    proposal: r.one.proposals({
      from: r.decisionsVoteDraftProposals.proposalId,
      to: r.proposals.id,
      alias: 'decisionsVoteDraftProposal_proposal',
      optional: false,
    }),
  },

  /**
   * Profile invites relations
   *
   * profileId and invitedBy are NOT NULL. accessRoleId is null on a
   * role-less invite.
   */
  profileInvites: {
    profile: r.one.profiles({
      from: r.profileInvites.profileId,
      to: r.profiles.id,
      optional: false,
    }),
    accessRole: r.one.accessRoles({
      from: r.profileInvites.accessRoleId,
      to: r.accessRoles.id,
    }),
    inviteeProfile: r.one.profiles({
      from: r.profileInvites.inviteeProfileId,
      to: r.profiles.id,
      alias: 'profileInvite_invitee',
    }),
    inviter: r.one.profiles({
      from: r.profileInvites.invitedBy,
      to: r.profiles.id,
      alias: 'profileInvite_inviter',
      optional: false,
    }),
  },

  /**
   * Profile users relations
   *
   * Links profile users to their assigned roles.
   */
  profileUsers: {
    profile: r.one.profiles({
      from: r.profileUsers.profileId,
      to: r.profiles.id,
      optional: false,
    }),
    roles: r.many.profileUserToAccessRoles({
      from: r.profileUsers.id,
      to: r.profileUserToAccessRoles.profileUserId,
    }),
    /** Permissions granted to the member directly, one row per zone. */
    zonePermissions: r.many.profileUserPermissionsOnAccessZones({
      from: r.profileUsers.id,
      to: r.profileUserPermissionsOnAccessZones.profileUserId,
    }),
    authUser: r.one.authUsers({
      from: r.profileUsers.authUserId,
      to: r.authUsers.id,
      optional: false,
    }),
  },

  profileUserPermissionsOnAccessZones: {
    profileUser: r.one.profileUsers({
      from: r.profileUserPermissionsOnAccessZones.profileUserId,
      to: r.profileUsers.id,
      optional: false,
    }),
    accessZone: r.one.accessZones({
      from: r.profileUserPermissionsOnAccessZones.accessZoneId,
      to: r.accessZones.id,
      optional: false,
    }),
  },

  /**
   * Profile user to access roles relations (join table)
   *
   * Links the join table to the actual access role.
   */
  profileUserToAccessRoles: {
    accessRole: r.one.accessRoles({
      from: r.profileUserToAccessRoles.accessRoleId,
      to: r.accessRoles.id,
      optional: false,
    }),
  },

  /**
   * Access role relations
   *
   * Links access roles to their zone permissions.
   */
  accessRoles: {
    zonePermissions: r.many.accessRolePermissionsOnAccessZones({
      from: r.accessRoles.id,
      to: r.accessRolePermissionsOnAccessZones.accessRoleId,
    }),
  },

  /**
   * Access role permissions on access zones relations (join table)
   *
   * Links the join table to the access role and access zone.
   */
  accessRolePermissionsOnAccessZones: {
    accessRole: r.one.accessRoles({
      from: r.accessRolePermissionsOnAccessZones.accessRoleId,
      to: r.accessRoles.id,
      optional: false,
    }),
    accessZone: r.one.accessZones({
      from: r.accessRolePermissionsOnAccessZones.accessZoneId,
      to: r.accessZones.id,
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.accessRolePermissionsOnAccessZones.profileId,
      to: r.profiles.id,
    }),
  },

  /**
   * Organization relations
   *
   * profileId is NOT NULL.
   */
  organizations: {
    profile: r.one.profiles({
      from: r.organizations.profileId,
      to: r.profiles.id,
      optional: false,
    }),
    organizationUsers: r.many.organizationUsers({
      from: r.organizations.id,
      to: r.organizationUsers.organizationId,
    }),
    whereWeWork: r.many.organizationsWhereWeWork({
      from: r.organizations.id,
      to: r.organizationsWhereWeWork.organizationId,
    }),
    links: r.many.links({
      from: r.organizations.id,
      to: r.links.organizationId,
    }),
    strategies: r.many.organizationsStrategies({
      from: r.organizations.id,
      to: r.organizationsStrategies.organizationId,
    }),
  },

  /**
   * Organizations strategies (join to taxonomy terms).
   */
  organizationsStrategies: {
    // @ts-expect-error - taxonomyTerms self-referential parentId breaks inference
    term: r.one.taxonomyTerms({
      from: r.organizationsStrategies.taxonomyTermId,
      // @ts-expect-error - see above
      to: r.taxonomyTerms.id,
      optional: false,
    }),
  },

  /**
   * Organization user relations
   *
   * organizationId is NOT NULL. authUserId links to the service user.
   */
  organizationUsers: {
    organization: r.one.organizations({
      from: r.organizationUsers.organizationId,
      to: r.organizations.id,
      optional: false,
    }),
    serviceUser: r.one.users({
      from: r.organizationUsers.authUserId,
      to: r.users.authUserId,
    }),
    authUser: r.one.authUsers({
      from: r.organizationUsers.authUserId,
      to: r.authUsers.id,
      optional: false,
    }),
    roles: r.many.organizationUserToAccessRoles({
      from: r.organizationUsers.id,
      to: r.organizationUserToAccessRoles.organizationUserId,
    }),
  },

  /**
   * Organization user to access roles relations (join table)
   */
  organizationUserToAccessRoles: {
    organizationUser: r.one.organizationUsers({
      from: r.organizationUserToAccessRoles.organizationUserId,
      to: r.organizationUsers.id,
      optional: false,
    }),
    accessRole: r.one.accessRoles({
      from: r.organizationUserToAccessRoles.accessRoleId,
      to: r.accessRoles.id,
      optional: false,
    }),
  },

  /**
   * Organizations where we work relations (join table)
   */
  organizationsWhereWeWork: {
    organization: r.one.organizations({
      from: r.organizationsWhereWeWork.organizationId,
      to: r.organizations.id,
      optional: false,
    }),
    location: r.one.locations({
      from: r.organizationsWhereWeWork.locationId,
      to: r.locations.id,
      optional: false,
    }),
  },

  /**
   * Organization relationship relations
   *
   * Self-referential edges between two organizations (source/target).
   */
  organizationRelationships: {
    sourceOrganization: r.one.organizations({
      from: r.organizationRelationships.sourceOrganizationId,
      to: r.organizations.id,
      alias: 'organizationRelationship_source',
      optional: false,
    }),
    targetOrganization: r.one.organizations({
      from: r.organizationRelationships.targetOrganizationId,
      to: r.organizations.id,
      alias: 'organizationRelationship_target',
      optional: false,
    }),
  },

  /**
   * Allow list relations
   */
  allowList: {
    organization: r.one.organizations({
      from: r.allowList.organizationId,
      to: r.organizations.id,
    }),
  },

  /**
   * Join profile requests relations
   */
  joinProfileRequests: {
    requestProfile: r.one.profiles({
      from: r.joinProfileRequests.requestProfileId,
      to: r.profiles.id,
      alias: 'joinProfileRequest_requestProfile',
      optional: false,
    }),
    targetProfile: r.one.profiles({
      from: r.joinProfileRequests.targetProfileId,
      to: r.profiles.id,
      alias: 'joinProfileRequest_targetProfile',
      optional: false,
    }),
  },

  /**
   * User relations
   *
   * profileId, currentProfileId, and lastOrgId are nullable.
   */
  users: {
    profile: r.one.profiles({
      from: r.users.profileId,
      to: r.profiles.id,
      alias: 'user_profile',
    }),
    currentProfile: r.one.profiles({
      from: r.users.currentProfileId,
      to: r.profiles.id,
      alias: 'user_currentProfile',
    }),
    currentOrganization: r.one.organizations({
      from: r.users.lastOrgId,
      to: r.organizations.id,
    }),
    organizationUsers: r.many.organizationUsers({
      from: r.users.authUserId,
      to: r.organizationUsers.authUserId,
    }),
    avatarImage: r.one.objectsInStorage({
      from: r.users.avatarImageId,
      to: r.objectsInStorage.id,
    }),
    authUser: r.one.authUsers({
      from: r.users.authUserId,
      to: r.authUsers.id,
      optional: false,
    }),
  },

  /**
   * Resource collection relations
   *
   * Many-to-many: a collection lives on many profiles via
   * resourceCollectionProfiles, and contains many resources via
   * resourceCollectionItems.
   */
  resourceCollections: {
    items: r.many.resourceCollectionItems({
      from: r.resourceCollections.id,
      to: r.resourceCollectionItems.collectionId,
    }),
    profileLinks: r.many.resourceCollectionProfiles({
      from: r.resourceCollections.id,
      to: r.resourceCollectionProfiles.collectionId,
    }),
    addedBy: r.one.profiles({
      from: r.resourceCollections.addedByProfileId,
      to: r.profiles.id,
    }),
  },

  /**
   * Resource collection item relations (join row between a collection and a resource).
   */
  resourceCollectionItems: {
    collection: r.one.resourceCollections({
      from: r.resourceCollectionItems.collectionId,
      to: r.resourceCollections.id,
      optional: false,
    }),
    resource: r.one.resources({
      from: r.resourceCollectionItems.resourceId,
      to: r.resources.id,
      optional: false,
    }),
    addedBy: r.one.profiles({
      from: r.resourceCollectionItems.addedByProfileId,
      to: r.profiles.id,
    }),
  },

  /**
   * Resource collection profile relations (join row between a collection and a profile).
   */
  resourceCollectionProfiles: {
    collection: r.one.resourceCollections({
      from: r.resourceCollectionProfiles.collectionId,
      to: r.resourceCollections.id,
      optional: false,
    }),
    profile: r.one.profiles({
      from: r.resourceCollectionProfiles.profileId,
      to: r.profiles.id,
      optional: false,
    }),
    addedBy: r.one.profiles({
      from: r.resourceCollectionProfiles.addedByProfileId,
      to: r.profiles.id,
    }),
  },

  /**
   * Resource relations
   *
   * Each row is either a link (linkUrl populated) or a document
   * (attachmentId populated). Resources are attached to collections via
   * resourceCollectionItems.
   */
  resources: {
    attachment: r.one.attachments({
      from: r.resources.attachmentId,
      to: r.attachments.id,
    }),
    addedBy: r.one.profiles({
      from: r.resources.addedByProfileId,
      to: r.profiles.id,
    }),
    collectionItems: r.many.resourceCollectionItems({
      from: r.resources.id,
      to: r.resourceCollectionItems.resourceId,
    }),
  },

  /**
   * Taxonomy relations
   *
   * taxonomyTerms has a self-referential parentId which breaks Drizzle inference.
   */
  taxonomies: {
    // @ts-expect-error - taxonomyTerms self-referential parentId breaks inference
    taxonomyTerms: r.many.taxonomyTerms({
      from: r.taxonomies.id,
      // @ts-expect-error - see above
      to: r.taxonomyTerms.taxonomyId,
    }),
  },

  /**
   * Taxonomy term relations
   */
  taxonomyTerms: {
    taxonomy: r.one.taxonomies({
      // @ts-expect-error - taxonomyTerms self-referential parentId breaks inference
      from: r.taxonomyTerms.taxonomyId,
      to: r.taxonomies.id,
    }),
  },

  /**
   * Decision boundary relations
   *
   * A boundary links to the proposal category (taxonomy term) it auto-tags.
   * `taxonomyTermId` is nullable, so the term relation is optional.
   */
  decisionBoundaries: {
    // @ts-expect-error - taxonomyTerms self-referential parentId breaks inference
    taxonomyTerm: r.one.taxonomyTerms({
      from: r.decisionBoundaries.taxonomyTermId,
      // @ts-expect-error - see above
      to: r.taxonomyTerms.id,
    }),
  },

  /**
   * Moderation flag relations
   *
   * The flagged item is polymorphic (`itemType` + `itemId`, no FK) and resolved
   * manually in services, so only `flaggedBy` (who raised the flag, null for
   * automated) is expressed here.
   */
  moderationFlags: {
    flaggedBy: r.one.profiles({
      from: r.moderationFlags.flaggedByProfileId,
      to: r.profiles.id,
      alias: 'moderationFlag_flaggedBy',
    }),
  },

  activities: {
    actor: r.one.profiles({
      from: r.activities.actorId,
      to: r.profiles.id,
      alias: 'activity_actor',
    }),
    notifications: r.many.notifications({
      from: r.activities.id,
      to: r.notifications.activityId,
    }),
  },

  notifications: {
    activity: r.one.activities({
      from: r.notifications.activityId,
      to: r.activities.id,
      optional: false,
    }),
    user: r.one.authUsers({
      from: r.notifications.authUserId,
      to: r.authUsers.id,
      optional: false,
    }),
    deliveries: r.many.notificationDeliveries({
      from: r.notifications.id,
      to: r.notificationDeliveries.notificationId,
    }),
  },

  notificationDeliveries: {
    notification: r.one.notifications({
      from: r.notificationDeliveries.notificationId,
      to: r.notifications.id,
      optional: false,
    }),
  },
}));
