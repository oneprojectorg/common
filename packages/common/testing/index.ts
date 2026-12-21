export {
  NETWORK_TEST_EMAIL_DOMAIN,
  TEST_USER_DEFAULT_PASSWORD,
} from './constants';
export {
  createIsolatedSession,
  createIsolatedTestClient,
  createTestUser,
  deleteTestAuthUser,
  getCurrentTestSession,
  insertTestData,
  signInTestUser,
  signOutTestUser,
  supabaseTestAdminClient,
  supabaseTestClient,
} from './supabase';

export { TestDecisionsDataManager } from './helpers/TestDecisionsDataManager';
export { completeDecisionDuring } from './helpers/completeDecisionDuring';
export {
  addResultsPhase,
  createDevelopPhaseSetup,
  createDevelopProposalsMember,
  openDevelopWindow,
} from './helpers/developPhase';
export {
  emptyBlobPhases,
  loadPhaseRows,
  loadStoredPhaseFormKeys,
  setPhaseProposalForm,
  syncPhaseRows,
} from './helpers/phaseRowFixtures';
export { TestJoinProfileRequestDataManager } from './helpers/TestJoinProfileRequestDataManager';
export { TestOrganizationDataManager } from './helpers/TestOrganizationDataManager';
export { TestPhoneAuthDataManager } from './helpers/TestPhoneAuthDataManager';
export { TestProfileUserDataManager } from './helpers/TestProfileUserDataManager';
export { TestReviewsDataManager } from './helpers/TestReviewsDataManager';
export { TestTranslationDataManager } from './helpers/TestTranslationDataManager';
export {
  inviteEmail,
  signUpAllowlistedUser,
  signUpConfirmedUser,
  signUpNonAllowlistedUser,
  type RegisterCleanup,
} from './helpers/loginTestUtils';
export {
  dateAdvancementSchema,
  fourPhaseDateSchema,
  schemaMissingPipeline,
  schemaWithPipeline,
  schemaWithRankedBudgetPipeline,
  schemaWithThreePhases,
  schemaWithThreePhasesAndPipelines,
  schemaWithoutPipeline,
} from './helpers/pipelineSchemas';
export { buildProposalRow, buildVoteAggregation } from './helpers/proposalRows';

export {
  addUserToOrganization,
  createOrganization,
  createUser,
  findAuthUserByPhone,
  generateTestEmail,
  releaseTestPhoneNumber,
  type CreateOrganizationOptions,
  type CreateOrganizationResult,
  type CreateUserOptions,
  type TestAuthAccount,
  type GeneratedUser,
} from './data/test-data';

export {
  createDecisionInstance,
  createDecisionProcess,
  createInstanceMember,
  createProposal,
  getDecisionInstance,
  getSeededTemplate,
  grantDecisionProfileAccess,
  grantInstanceAdminWithoutReviewRole,
  grantInstanceReviewerRole,
  grantInstanceRole,
  makeDecisionPublic,
  SEEDED_SIMPLE_VOTING_TEMPLATE_NAME,
  SEEDED_TEMPLATE_PROFILE_SLUG,
  TEST_PERMISSION_BITS,
  testDevelopSchema,
  testMinimalSchema,
  testSimpleVotingSchema,
  type CreateDecisionInstanceOptions,
  type CreateDecisionInstanceResult,
  type CreateDecisionProcessOptions,
  type CreateDecisionProcessResult,
  type CreateInstanceMemberOptions,
  type CreateInstanceMemberResult,
  type CreateProposalOptions,
  type CreateProposalResult,
  type GrantDecisionProfileAccessOptions,
  type GrantInstanceRoleOptions,
  type MakeDecisionPublicOptions,
} from './data/decision-data';

export {
  addProposalToCategory,
  categoryTermUri,
  closeOpenProposalHistory,
  configureProcessReviews,
  createCategoryReviewer,
  createCategoryReviewerWithTerm,
  createProposalReview,
  createReviewAssignment,
  createReviewScenario,
  createRevisionRequest,
  createTestTaxonomyTerm,
  defaultReviewSettings,
  ensureProposalCategoryTerms,
  getCurrentProposalHistoryId,
  getLatestProposalHistoryId,
  reviseProposal,
  type CreateCategoryReviewerOptions,
  type CreateProposalReviewOptions,
  type CreateReviewAssignmentOptions,
  type CreateReviewScenarioOptions,
  type CreateReviewScenarioResult,
  type CreateRevisionRequestOptions,
  type EnsuredCategoryTerm,
  type ReviewSettings,
} from './data/review-data';

export {
  createCollaborationDocument,
  createCollaborationDocumentVersion,
  deleteCollaborationDocument,
  getProposalFieldFragments,
  textFragment,
  writeProposalDocument,
  type ProposalFieldValue,
  type WriteProposalDocumentOptions,
} from './data/collaboration-data';
