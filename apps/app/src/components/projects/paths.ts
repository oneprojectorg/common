export const PROJECTS_PATH = '/projects';

export const NEW_PROJECT_PATH = `${PROJECTS_PATH}/new`;

export const getProjectPath = (slug: string) => `${PROJECTS_PATH}/${slug}`;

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
