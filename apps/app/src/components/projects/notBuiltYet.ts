'use client';

import { toast } from '@op/sense/Toast';
import { usePostHog } from 'posthog-js/react';

import { useTranslations } from '@/lib/i18n';

/** A Projects control that has no backend yet. Extend it as parts are added. */
export type NotBuiltYetAction =
  | 'list_tab_following'
  | 'list_status_filter'
  | 'page_set_cadence'
  | 'page_stewards_edit'
  | 'page_cover_remove'
  | 'page_visibility'
  | 'page_archive'
  | 'update_status'
  | 'wizard_source_proposal'
  | 'wizard_stewards_add'
  | 'wizard_visibility'
  | 'wizard_cadence';

/**
 * Returns a function that shows the "Not built yet" toast and records which
 * control the person selected, to measure demand for it.
 */
export const useNotBuiltYet = () => {
  const t = useTranslations('projects');
  const posthog = usePostHog();

  return (action: NotBuiltYetAction) => {
    toast(t('notBuiltYet'));
    posthog.capture('project_unbuilt_action_selected', { action });
  };
};
