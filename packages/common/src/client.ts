// Client-safe exports for @op/common
// This file should only export types and schemas that don't depend on server-only modules

export * from './money';
export * from './services/decision/proposalDataSchema';
export * from './services/decision/schemas/reviews';
export * from './services/decision/schemas/developSources';
export * from './services/decision/schemas/processCategory';
export * from './services/decision/schemas/proposalExportReviewFields';
export {
  getProposalExportFields,
  getTemplateFieldKey,
  toCustomFieldKey,
  type ProposalExportField,
  type ProposalExportFixedFieldKey,
  type ProposalExportFixedFieldType,
  type ProposalExportLinkFieldKey,
} from './services/decision/exports/getProposalExportFields';
export {
  phaseIdSchema,
  instanceRefSchema,
  instancePhaseRefSchema,
  instanceOptionalPhaseRefSchema,
  type InstanceRef,
  type InstancePhaseRef,
  type InstanceOptionalPhaseRef,
} from './services/decision/schemas/instance';
export {
  PROPOSAL_FIELD_DESCRIPTION_MAX_LENGTH,
  RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH,
  getPhaseFormSchemasInputSchema,
  phaseFormSchemaInputSchema,
  phaseFormSchemaSchema,
  proposalTemplateInputSchema,
  reviewFormJsonSchemaSchema,
  type GetPhaseFormSchemasInput,
  type PhaseFormSchemaInput,
} from './services/decision/schemas/phaseFormSchemas';
export {
  addPhaseInviteeInputSchema,
  copyPhaseInviteesInputSchema,
  listPhaseInviteesInputSchema,
  phaseInviteeCountsInputSchema,
  phaseInviteeCountsSchema,
  phaseInviteeRefInputSchema,
  phaseInviteeSchema,
  phaseInviteesInputSchema,
  sentPhaseInvitesSchema,
  PHASE_INVITEE_ADDS_PER_MINUTE,
} from './services/decision/schemas/phaseInvitees';
// Re-exported from the decision utils so client components can resolve
// phase-level settings without pulling in the server-only utils barrel.
export {
  allowsComments,
  allowsExternalBallots,
  areCommentsAllowed,
  canEditProposals,
  collectsProposals,
  getPhaseReviewSettings,
  getPreviousReviewPhases,
  getResultsDisplay,
  getVoterCostField,
  getVoterEnrolment,
  getVoterBudget,
  hasOpenReviews,
  hasVotingPhase,
  isDevelopPhase,
  isRankedVoting,
  isReviewPhase,
  isSubmitPhase,
  isVotingPhase,
  resolvePhaseKind,
  resolveReviewPhaseId,
  resolveReviewSettings,
  type ReviewSettings,
} from './services/decision/utils/phaseSettings';
export {
  assertInstancePhase,
  getInstanceCurrentPhase,
} from './services/decision/utils/instance';
export {
  CURRENT_PHASE_MISSING,
  CURRENT_PHASE_UNDELETABLE,
  STARTED_PHASES_LOCKED,
  getPhaseIndex,
  getPreviousPhases,
  getStartedPhasesChange,
  isPhaseAtOrBefore,
} from './services/decision/utils/phaseOrder';
export {
  getDevelopPlaceholder,
  type PhasePlaceholderState,
} from './services/decision/utils/getDevelopPlaceholder';
export {
  getLockedPhaseIds,
  isPhaseDated,
  reflowPhaseDates,
} from './services/decision/utils/phaseReorder';
export { getPhaseFormSchema } from './services/decision/utils/getPhaseFormSchema';
export { isPhaseReady } from './services/decision/utils/phaseReadiness';
export {
  hasAboutText,
  hasViewableOverviewBody,
} from './services/decision/utils/aboutText';
export {
  PROCESS_NOUNS,
  type ProcessNoun,
  type ProcessNounStage,
  getInstanceProcessNoun,
  getProcessNoun,
  getProcessType,
} from './services/decision/utils/processNoun';
export {
  type ProposalFieldIssue,
  getProposalFieldIssues,
  isProposalFormValid,
} from './services/decision/utils/proposalFormValidity';
export {
  attachmentSchema,
  documentContentSchema,
  proposalAccessSchema,
  proposalAttachmentSchema,
  proposalSchema,
  reviewedProposalVersionSchema,
  proposalListSchema,
  proposalLocationsSchema,
  proposalFilterCountsSchema,
  proposalProfileSchema,
  storageItemSchema,
  allProposalsFilterSchema,
  allProposalsListItemSchema,
  allProposalsListSchema,
  proposalCategoryIdsSchema,
  proposalSearchSchema,
  phaseProposalListSchema,
  type Proposal,
  type ReviewedProposalVersion,
  type ProposalList,
  type PhaseProposalList,
  type ProposalLocations,
  type ProposalFilterCounts,
  type ProposalProfile,
  type AllProposalsFilter,
  type AllProposalsListItem,
  type AllProposalsList,
} from './services/decision/schemas/proposal';
export { SEARCH_MAX_LENGTH } from './services/decision/schemas/search';
export {
  adminDecisionInstanceSchema,
  type AdminDecisionInstance,
  adminProfileRefSchema,
  type AdminProfileRef,
  adminDecisionPhaseSchema,
  type AdminDecisionPhase,
  adminDecisionConfigSchema,
  type AdminDecisionConfig,
  adminDecisionInstanceDetailSchema,
  type AdminDecisionInstanceDetail,
  adminReviewAssignmentSchema,
  type AdminReviewAssignment,
  adminDecisionReviewerSchema,
  type AdminDecisionReviewer,
  adminAssignableProposalSchema,
  type AdminAssignableProposal,
  adminEligibleReviewerSchema,
  type AdminEligibleReviewer,
  adminDecisionReviewAssignmentsSchema,
  type AdminDecisionReviewAssignments,
} from './services/decision/schemas/adminDecisionInstance';
export {
  phaseReviewerSummariesInputSchema,
  type PhaseReviewerSummariesInput,
  type PhaseReviewerSummariesParams,
  reviewerStatusSchema,
  type ReviewerStatus,
  reviewerSortSchema,
  type ReviewerSort,
  DEFAULT_REVIEWER_SORT,
  phaseReviewerSummarySchema,
  type PhaseReviewerSummary,
  phaseReviewerSummariesSchema,
  type PhaseReviewerSummaries,
  reviewerAssignmentsSchema,
  type ReviewerAssignments,
  reviewReminderRecipientsInputSchema,
  type ReviewReminderRecipientsParams,
  reviewReminderRecipientSchema,
  type ReviewReminderRecipient,
  reviewReminderRecipientsSchema,
  type ReviewReminderRecipients,
  sendReviewReminderInputSchema,
  type SendReviewReminderInput,
  sendReviewReminderResultSchema,
  type SendReviewReminderResult,
} from './services/decision/schemas/reviewAssignments';
export {
  REVIEW_REMINDER_MAX_RECIPIENTS,
  REVIEW_REMINDER_MESSAGE_MAX_LENGTH,
  type ReviewReminderToken,
  getReviewerFirstName,
} from './services/decision/reviewReminderTemplate';
export {
  proposalAllocationSchema,
  type ProposalAllocation,
  proposalSelectionSchema,
  type ProposalSelection,
} from './services/decision/schemas/selection';
export {
  MERGE_NOTE_MAX_LENGTH,
  mergeProposalsInputSchema,
  unmergeProposalInputSchema,
  listProposalRelationshipsInputSchema,
  proposalRelationshipListSchema,
  relatedProposalSchema,
  type MergeProposalsInput,
  type UnmergeProposalInput,
  type ListProposalRelationshipsInput,
  type ProposalRelationshipList,
  type RelatedProposal,
} from './services/decision/schemas/proposalRelationships';
export {
  REJECTION_NOTE_MAX_LENGTH,
  RejectionReason,
  rejectionReasonSchema,
  rejectProposalInputSchema,
  unrejectProposalInputSchema,
  type RejectProposalInput,
  type UnrejectProposalInput,
} from './services/decision/schemas/rejectProposal';
export {
  advanceProposalInputSchema,
  getProposalAdvanceTargetInputSchema,
  proposalAdvanceTargetSchema,
} from './services/decision/schemas/advanceProposal';
export {
  listContributingProposalsInputSchema,
  contributingProposalListSchema,
  type ListContributingProposalsInput,
  type ContributingProposalList,
} from './services/decision/schemas/contributingProposals';
export {
  proposalWithSourcesListSchema,
  type ProposalWithSources,
  type ProposalWithSourcesList,
  type ReviewPhase,
} from './services/decision/schemas/proposalWithSources';
export {
  profileUserSchema,
  profileUserWithProfileSchema,
  profileUserWithRolesSchema,
  type ProfileUser,
  type ProfileUserBase,
} from './services/profile/schemas/profileUser';
export {
  profileMinimalSchema,
  storageItemMinimalSchema,
  type ProfileMinimal,
  type StorageItemMinimal,
} from './services/profile/schemas/profileMinimal';
export {
  accountContactSchema,
  type AccountContact,
} from './services/profile/schemas/accountContact';
export {
  accessRoleMinimalSchema,
  type AccessRoleMinimal,
} from './services/access/schemas/accessRole';
export {
  organizationUserSchema,
  type OrganizationUserBase,
} from './services/organization/schemas/organizationUser';
export * from './services/decision/types';
export {
  attachmentSummarySchema,
  resourceWithSignedUrlSchema,
  resourceInCollectionSchema,
  resourceListSchema,
  collectionSchema,
  collectionListSchema,
  type AttachmentSummary,
  type ResourceDTO,
  type ResourceInCollectionDTO,
  type ResourceListResult,
  type CollectionDTO,
  type CollectionListResult,
} from './services/resources/schemas';
export {
  SYSTEM_FIELD_KEYS,
  getFormSchemaFieldOrder,
  type FormSchemaFieldOrder,
} from './services/decision/getFormSchemaFieldOrder';
export { getProposalFragmentNames } from './services/decision/getProposalFragmentNames';
export {
  templateCollectsLocation,
  getLocationFieldMapView,
  getLocationNoteMaxLength,
} from './services/decision/templateLocation';
export {
  getProcessBudget,
  type ProcessBudgetPhase,
  getTemplateBudgetCurrency,
  templateCollectsBudget,
} from './services/decision/templateBudget';
export {
  PROCESS_NAME_MAX_LENGTH,
  PROCESS_NAME_MIN_LENGTH,
  PHASE_KINDS,
  PROCESS_TYPES,
  type CreateInstanceInput,
  type InstancePhaseInput,
  type PhaseKind,
  type ProcessType,
  createInstanceSchema,
} from './services/decision/schemas/createInstance';
export {
  getPresetRules,
  type PhaseRulesPreset,
} from './services/decision/getPresetRules';
export {
  MAX_PHASE_NAME_LENGTH,
  phaseNameInputSchema,
} from './services/decision/schemas/phaseName';
export {
  RESULT_NOTIFICATION_MESSAGE_MAX_LENGTH,
  type ResultNotificationMessages,
  resultNotificationMessagesSchema,
  resultNotificationToken,
} from './services/decision/resultNotificationTemplate';
export {
  buildMoneyFieldAnswer,
  getMoneyFieldCurrency,
  getMoneyFieldMinimum,
  isMoneyFieldSchema,
  resolveMoneyDisplayCurrency,
} from './services/decision/rubric/money';
export {
  formatUnitAmount,
  getFieldUnit,
  getUnitLabel,
  getVoterBudgetUnit,
  isAtMost,
  isSameUnit,
  getFieldAmount,
  sumAmounts,
} from './services/decision/fieldUnit';
export { readFormJsonSchema } from './services/decision/readFormJsonSchema';
export { assembleProposalData } from './services/decision/assembleProposalData';
export { relaxLocationCategoryRequirement } from './services/decision/relaxLocationCategoryRequirement';
export {
  SchemaValidator,
  schemaValidator,
  type SchemaValidationResult,
} from './services/decision/schemaValidator';
export {
  customFormSchema,
  customFormWithPhaseSchema,
  customFormTriggerSchema,
  customFormCapabilitySchema,
  customFormSubmissionSchema,
  customFormFieldSchema,
  customFormDefinitionInputSchema,
  createCustomFormInputSchema,
  createCustomFormSubmissionInputSchema,
  deleteCustomFormInputSchema,
  getCustomFormForProfileInputSchema,
  listCustomFormsInputSchema,
  updateCustomFormInputSchema,
  CUSTOM_FORM_DEFINITION_MAX_BYTES,
  CUSTOM_FORM_MAX_FIELDS,
  CUSTOM_FORM_SUBMISSION_MAX_BYTES,
  type CustomFormDTO,
  type CustomFormWithPhaseDTO,
  type CustomFormSubmissionDTO,
  type CustomFormDefinitionSchema,
  type CustomFormDefinitionInput,
  type CustomFormField,
  type CreateCustomFormInput,
  type CreateCustomFormSubmissionInput,
  type DeleteCustomFormInput,
  type GetCustomFormForProfileInput,
  type ListCustomFormsInput,
  type UpdateCustomFormInput,
  type CustomFormTrigger,
  type CustomFormCapability,
  isCustomFormDefinition,
} from './services/customForms/schemas/customForm';
export {
  getFormRequiredCapabilities,
  getFormTrigger,
} from './services/customForms/utils';
export { serverExtensions } from './services/decision/tiptapExtensions';
export { tiptapDocToPlainText } from './services/decision/tiptapDocToPlainText';
export { sanitizeTiptapDoc } from './services/decision/sanitizeTiptapDoc';
// Re-exported so API encoders / app consumers can type stored rich-text bodies
// (TipTap JSON docs) without taking a direct @tiptap/core dependency.
export type { JSONContent } from '@tiptap/core';
export {
  getRubricScoringInfo,
  OVERALL_RECOMMENDATION_KEY,
  RECOMMENDATION_OPTION,
  type RecommendationValue,
  isOverallRecommendationField,
} from './services/decision/getRubricScoringInfo';
export {
  REVIEWS_POLICIES,
  REVIEWS_SCOPES,
  RESULTS_DISPLAYS,
  phaseReviewSettingsSchema,
  type PhaseReviewSettings,
  type PhaseRulesSectionPatch,
  type ResultsDisplay,
  type ReviewsScope,
  type UiSchema,
  type VoterEnrolmentRule,
} from './services/decision/schemas/types';
export {
  developPlaceholderSchema,
  isLastPhase,
  type PhaseSettingsSchema,
} from './services/decision/schemas/instanceData';
export { selectionPipelineSchema } from './services/decision/selectionPipeline/schema';
export {
  VOTING_INELIGIBLE_STATUSES,
  isVotingEligible,
} from './services/decision/votingEligibility';

// Shared upload defaults (no server dependencies). The allowlist and size
// cap apply to every user-uploaded storage object; per-feature modules
// still expose their own bucket / path prefix / etc.
export {
  ALLOWED_UPLOAD_MIME_TYPES,
  DEFAULT_UPLOAD_SIZE_LIMIT,
  IMAGE_UPLOAD_SIZE_LIMIT,
  assetPublicUrl,
  isAllowedUploadMimeType,
  type AllowedUploadMimeType,
} from './utils/storage';

export {
  ARCHIVED_PROJECT_STATUS,
  DROPPED_PROJECT_STATUS,
  ON_HOLD_PROJECT_STATUS,
  PROJECT_DESCRIPTION_MAX_LENGTH,
  PROJECT_HISTORY_EVENT_TYPES,
  PROJECT_NAME_MAX_LENGTH,
  PROJECT_PHASES_MAX_COUNT,
  PROJECT_PHASES_MIN_COUNT,
  PROJECT_PHASE_COLORS,
  PROJECT_PHASE_KINDS,
  PROJECT_PHASE_LABEL_MAX_LENGTH,
  PROJECT_PROPOSALS_MAX_COUNT,
  PROJECTS_FROM_PROPOSALS_MAX_COUNT,
  PROJECT_STATUS_KINDS,
  PROJECT_STEWARDS_MAX_COUNT,
  PROJECT_WEBSITE_MAX_LENGTH,
  createProjectsFromProposalsInputSchema,
  createProjectInputSchema,
  getProjectInputSchema,
  getProjectPhaseKind,
  getProjectPhasesInputSchema,
  getProjectStatusCountsInputSchema,
  isProjectStatusKind,
  listProcessesWithUnconvertedProposalsInputSchema,
  listUnconvertedProposalsInputSchema,
  listProjectFollowersInputSchema,
  listProjectHistoryInputSchema,
  listProjectStatusUpdatesInputSchema,
  listProjectStewardsInputSchema,
  listProjectsByProposalsInputSchema,
  listProjectsInputSchema,
  listStewardshipAsksInputSchema,
  projectPhaseStatusSchema,
  projectPhasesSchema,
  projectLocationSchema,
  projectProposalsInputSchema,
  projectRefInputSchema,
  restoreProjectInputSchema,
  projectStatusSchema,
  projectStewardsInputSchema,
  setProjectStatusInputSchema,
  updateProjectInputSchema,
  updateProjectPhasesInputSchema,
  type CreateProjectInput,
  type ListProjectsInput,
  type ProjectHistoryEventType,
  type ProjectListOrder,
  type ProjectPhase,
  type ProjectPhaseColor,
  type ProjectPhaseKind,
  type ProjectPhaseStatus,
  type ProjectStatus,
  type ProjectStatusKind,
  type ProjectStewardsInput,
  type UpdateProjectInput,
  DEFAULT_PROJECT_UPDATE_CADENCE_MONTHS,
  PROJECT_UPDATE_CADENCE_MONTHS,
  projectUpdateCadenceInputSchema,
  setProjectUpdateCadenceInputSchema,
  type ProjectUpdateCadenceInput,
} from './services/projects/schemas';

export { getNextCadenceDate } from './services/cadence';

// Resource constants (no server dependencies)
export {
  MAX_RESOURCE_FILE_SIZE,
  RESOURCE_DESCRIPTION_MAX_LEN,
  RESOURCE_TITLE_MAX_LEN,
  httpUrlSchema,
  resourcePathPrefix,
} from './services/resources/constants';

// Proposal attachment constants (no server dependencies). Surfaced here so
// the proposal attachment UI ('use client') can import the same size cap
// the server enforces without dragging the full `@op/common` barrel (and
// its server-only deps) into the client bundle.
export { MAX_PROPOSAL_ATTACHMENT_FILE_SIZE } from './services/decision/proposalAttachmentStorage';

export {
  listProposalCommentsSchema,
  type ListProposalCommentsInput,
} from './services/posts/schemas';

export {
  EXTERNAL_BALLOT_BLOCKERS,
  externalBallotBatchSummarySchema,
  externalBallotOptionsSchema,
  createExternalBallotBatchInputSchema,
  createdExternalBallotBatchSchema,
  getExternalBallotOptionsInputSchema,
  getExternalBallotPreviewInputSchema,
  listExternalBallotBatchesInputSchema,
  type ExternalBallotBlocker,
} from './services/decision/externalBallotBatches/schemas';
export { MAX_EXTERNAL_BALLOTS_PER_BATCH } from './services/decision/externalBallotBatches/constants';

// Translation constants (no server dependencies)
import { SUPPORTED_LOCALES } from './services/translation/locales';

export {
  SUPPORTED_LOCALES,
  isSupportedLocale,
  LOCALE_TO_DEEPL,
} from './services/translation/locales';
export type { SupportedLocale } from './services/translation/locales';
export { parseTranslatedMeta } from './services/translation/parseTranslatedMeta';
export type { PostTranslation } from './services/translation/translatePost';
export type { ProposalTranslation } from './services/translation/translateProposal';
export type { ResourceTranslation } from './services/translation/translateResources';
export type { ReviewTranslation } from './services/translation/translateReview';
export type { RevisionRequestTranslation } from './services/translation/translateRevisionRequest';
export type {
  TranslatedFieldValue,
  TranslatedFields,
} from './services/translation/translatedFields';

// Re-exported from utils so client components can import it without pulling in
// the server-only utils barrel (which depends on drizzle).
export { hasEmail, selectEmailRecipients } from './utils/email';
export {
  PAGE_LIMIT,
  list,
  next,
  nextCursor,
  paginated,
  paginationInput,
  total,
  type PageLimitTier,
  type Paginated,
  type PaginationInput,
} from './utils/pagination';

// Whitelist of safe redirect-path prefixes. Every legitimate app route lives
// under a locale segment (en/es/fr/…) or under `/info`. Anything else —
// `//evil`, `/\evil`, `/api/*`, `https://evil`, etc. — never matches and is
// rejected. Adding a new top-level segment requires extending this list; a
// missed update fails loudly (user lands on `/` after login).
const SAFE_REDIRECT_PATH_RE = new RegExp(
  `^/(?:${SUPPORTED_LOCALES.join('|')}|info)(?:[/?#]|$)`,
);

// A login page is itself under a locale prefix (e.g. `/en/login`), so it
// passes the whitelist above. Redirecting back to it after a successful login
// would bounce an authenticated user straight onto another login screen — an
// infinite loop. Reject any login target (bare `/login` or locale-prefixed)
// explicitly so it never qualifies as a safe redirect.
const LOGIN_PATH_RE = /^\/(?:[a-z]{2}\/)?login(?:[/?#]|$)/;

/**
 * Validate a relative redirect path and return its safe canonical (decoded)
 * form. Accepts both already-decoded paths (the common case after
 * `searchParams.get`) and percent-encoded paths like `%2Fen%2Fprofile%2Fx`
 * (which can arrive when the redirect param hasn't been URL-decoded). Returns
 * `null` if the path is unsafe or doesn't target a known app route prefix.
 *
 * Callers should redirect to the **returned** string, not the original input —
 * `redirect()` / `new URL()` don't decode percent sequences, so passing the
 * encoded form lands the user on a literal-`%2F` path that won't route.
 */
export function getSafeRedirectPath(path: string | null): string | null {
  if (path == null) {
    return null;
  }
  // Decode percent-encoded paths once. We only decode when the input doesn't
  // already look like a path so legitimate paths with embedded `%XX` sequences
  // (e.g. `/foo%20bar`) are left alone.
  let candidate = path;
  if (candidate.startsWith('%')) {
    try {
      candidate = decodeURIComponent(candidate);
    } catch {
      return null;
    }
  }
  if (!SAFE_REDIRECT_PATH_RE.test(candidate)) {
    return null;
  }
  // Never redirect back onto a login page — that would loop an authenticated
  // user back to where they started.
  if (LOGIN_PATH_RE.test(candidate)) {
    return null;
  }
  return candidate;
}

export function isSafeRedirectPath(path: string | null): path is string {
  return getSafeRedirectPath(path) !== null;
}

// The login panel validates a phone number before enabling its submit button.
// GoTrue answers the browser directly, so this is the only check the number
// passes before Twilio Verify sees it.
export {
  fromGoTruePhoneFormat,
  isValidTypedPhoneNumber,
  normalizePhoneNumber,
  phoneNumberSchema,
  safeParsePhoneNumber,
  toGoTruePhoneFormat,
} from './services/notification/schemas';
export type { PhoneNumber } from './services/notification/schemas';
export {
  SMS_MAX_BODY_LENGTH,
  clipSmsText,
  splitSmsBody,
} from './services/sms/text';
export {
  PERSONAL_DATA_EXPORT_FILE_LIFETIME_MS,
  PERSONAL_DATA_EXPORT_MAX_RUN_MS,
} from './services/personalDataExport/constants';
export {
  DASHBOARD_PERIODS,
  MIN_SURVEY_RESPONSES,
} from './services/platform/dashboard/constants';
export {
  dashboardMetricsSchema,
  dashboardPeriodSchema,
  type DashboardMetric,
  type DashboardMetrics,
  type DashboardMoneyMetric,
  type DashboardPeriod,
  type DashboardSurveyResult,
} from './services/platform/dashboard/schemas';
export {
  type SelectionCountRow,
  selectionCountRowSchema,
  type SelectionSortOrder,
  selectionSortOrderSchema,
} from './services/decision/schemas/selectionCount';
export * from './services/notifications/views';
