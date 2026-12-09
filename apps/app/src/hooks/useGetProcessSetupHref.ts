import { useFeatureFlag } from './useFeatureFlag';

/**
 * Returns a function that gives where an admin sets up a process: the process
 * page with the new process admin, the old builder at /edit without it.
 */
export const useGetProcessSetupHref = () => {
  const isProcessPageEnabled = useFeatureFlag('new_process_admin_enabled');

  return (slug: string) =>
    isProcessPageEnabled ? `/decisions/${slug}` : `/decisions/${slug}/edit`;
};
