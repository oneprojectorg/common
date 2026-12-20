import posthog from 'posthog-js';

/** "Set up projects" on a Home row of a process whose selected proposals have no project yet. */
export const trackProcessProjectsSetupSelected = ({
  processInstanceId,
  unconvertedProposalCount,
}: {
  processInstanceId: string;
  unconvertedProposalCount: number;
}) =>
  posthog.capture('process_projects_setup_selected', {
    process_instance_id: processInstanceId,
    unconverted_proposal_count: unconvertedProposalCount,
  });
