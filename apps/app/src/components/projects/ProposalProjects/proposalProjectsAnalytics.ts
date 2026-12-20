import posthog from 'posthog-js';

/** How the picked proposals become projects: one each, or one together. */
export type ProposalProjectsMode = 'separate' | 'combined';

export const trackProposalProjectsSetupOpened = ({
  processInstanceId,
  proposalCount,
  mode,
}: {
  processInstanceId: string;
  proposalCount: number;
  mode: ProposalProjectsMode;
}) =>
  posthog.capture('proposal_projects_setup_opened', {
    process_instance_id: processInstanceId,
    proposal_count: proposalCount,
    mode,
  });

export const trackProposalProjectsAllSelected = ({
  processInstanceId,
  proposalCount,
}: {
  processInstanceId: string;
  proposalCount: number;
}) =>
  posthog.capture('proposal_projects_all_selected', {
    process_instance_id: processInstanceId,
    proposal_count: proposalCount,
  });
