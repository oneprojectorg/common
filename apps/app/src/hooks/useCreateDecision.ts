'use client';

import { trpc } from '@op/api/client';
import { toast } from '@op/sense/Toast';
import { useMutation } from '@tanstack/react-query';

import { useRouter, useTranslations } from '@/lib/i18n';

import { useProcessSettingsHref } from './useProcessSettingsHref';

/**
 * Creates a decision process from the first available template and opens it
 * where admins set it up. `isCreating` stays true after success so the trigger keeps its
 * pending state until the navigation lands.
 */
export const useCreateDecision = () => {
  const t = useTranslations();
  const router = useRouter();
  const utils = trpc.useUtils();
  const getSettingsHref = useProcessSettingsHref();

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
      router.push(getSettingsHref(decisionProfile.slug));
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
