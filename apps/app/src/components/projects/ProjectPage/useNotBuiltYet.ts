import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

/** Shows the "Not built yet" toast for an action that has no backend yet. */
export const useNotBuiltYet = () => {
  const t = useTranslations('projects');

  return (_action: string) => {
    toast(t('notBuiltYet'));
  };
};
