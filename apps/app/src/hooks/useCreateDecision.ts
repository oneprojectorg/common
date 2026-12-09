'use client';

import { getProcessSetupHref } from '@/utils/getProcessSetupHref';
import { trpc } from '@op/api/client';
import { toast } from '@op/sense/Toast';
import { useMutation } from '@tanstack/react-query';

import { useRouter, useTranslations } from '@/lib/i18n';

import { useFeatureFlag } from './useFeatureFlag';

/**
 * Creates a decision process from the first available template and opens it
 * where admins set it up. `isCreating` stays true after success so the
 * trigger keeps its pending state until the navigation lands.
 */
export const useCreateDecision = () => {
  const t = useTranslations();
  const router = useRouter();
  const utils = trpc.useUtils();
  const isProcessPageEnabled = useFeatureFlag('new_process_admin_enabled');

  const mutation = useMutation({
    mutationFn: async () => {
      const { processes: templates } =
        await utils.decision.listProcesses.ensureData({});
      const firstTemplate = templates[0];
      if (!firstTemplate) {
        throw new Error('No decision process templates available');
      }
      return utils.client.decision.createInstanceFromTemplate.mutate({
        templateId: firstTemplate.id,
        name: `New ${firstTemplate.name}`,
      });
    },
    onSuccess: (decisionProfile) => {
      router.push(
        getProcessSetupHref(decisionProfile.slug, isProcessPageEnabled),
      );
    },
    onError: () => {
      toast.error(t('shell.createDecisionError'));
    },
  });

  return {
    createDecision: () => mutation.mutate(),
    isCreating: mutation.isPending || mutation.isSuccess,
  };
};
