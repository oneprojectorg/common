/**
 * Where an admin sets up a process: the process page with the new process
 * admin, the old builder at /edit without it.
 */
export const getProcessSetupHref = (
  slug: string,
  isProcessPageEnabled: boolean,
) => (isProcessPageEnabled ? `/decisions/${slug}` : `/decisions/${slug}/edit`);
