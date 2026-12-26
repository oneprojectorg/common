import posthog from 'posthog-js';

/**
 * A link to the results of a process whose selected proposals have no project
 * yet: "Set up projects" on Home, or "See the results" in the projects directory.
 */
export const trackProcessProjectsSetupSelected = ({
  processInstanceId,
  unconvertedProposalCount,
  source,
}: {
  processInstanceId: string;
  unconvertedProposalCount: number;
  source: 'home' | 'projects_directory';
}) =>
  posthog.capture('process_projects_setup_selected', {
    process_instance_id: processInstanceId,
    unconverted_proposal_count: unconvertedProposalCount,
    source,
  });
