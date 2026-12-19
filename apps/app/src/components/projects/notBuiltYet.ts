'use client';

import { toast } from '@op/sense/Toast';
import { usePostHog } from 'posthog-js/react';

import { useTranslations } from '@/lib/i18n';

/** A Projects control that has no backend yet. Extend it as parts are added. */
export type NotBuiltYetAction =
  | 'page_set_cadence'
  | 'page_cover_remove'
  | 'page_visibility'
  | 'page_steward_invite_email'
  | 'wizard_source_proposal'
  | 'wizard_visibility'
  | 'wizard_cadence'
  | 'wizard_steward_invite_email'
  | 'process_projects_edit_phases'
  | 'process_projects_steward_filter'
  | 'process_projects_sort'
  | 'process_projects_map_view'
  | 'process_projects_post_update'
  | 'process_projects_change_stewards';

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
