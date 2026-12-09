import { useFeatureFlag } from './useFeatureFlag';

/**
 * Where an admin goes to set up a process: the process page with the new
 * process admin, the old builder at /edit without it.
 */
export const useProcessSettingsHref = () => {
  const isProcessPageEnabled = useFeatureFlag('new_process_admin_enabled');

  return (slug: string) =>
    isProcessPageEnabled ? `/decisions/${slug}` : `/decisions/${slug}/edit`;
};
