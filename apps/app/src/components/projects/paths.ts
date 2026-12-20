export const PROJECTS_PATH = '/projects';

export const NEW_PROJECT_PATH = `${PROJECTS_PATH}/new`;

export const getProjectPath = (slug: string) => `${PROJECTS_PATH}/${slug}`;

/** The query parameter of the wizard that names the organization to start with. */
export const NEW_PROJECT_STEWARD_PARAM = 'steward';

export const getNewProjectForStewardPath = (stewardProfileId: string) =>
  `${NEW_PROJECT_PATH}?${new URLSearchParams({
    [NEW_PROJECT_STEWARD_PARAM]: stewardProfileId,
  }).toString()}`;

/** The query parameters of the wizard that starts from a selected proposal. */
export const PROPOSAL_SOURCE_PARAMS = {
  processInstanceId: 'processInstanceId',
  proposalId: 'proposalId',
} as const;

export const getNewProjectFromProposalPath = ({
  processInstanceId,
  proposalId,
}: {
  processInstanceId: string;
  proposalId: string;
}) =>
  `${NEW_PROJECT_PATH}?${new URLSearchParams({
    [PROPOSAL_SOURCE_PARAMS.processInstanceId]: processInstanceId,
    [PROPOSAL_SOURCE_PARAMS.proposalId]: proposalId,
  }).toString()}`;
