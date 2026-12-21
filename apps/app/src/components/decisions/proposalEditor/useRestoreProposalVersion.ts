'use client';

import { trpc } from '@op/api/client';
import {
  PROPOSAL_TITLE_MAX_LENGTH,
  normalizeProposalCategories,
  parseProposalData,
} from '@op/common/client';
import type { ProposalData } from '@op/common/client';
import { toast } from '@op/sense/Toast';
import type { JSONContent } from '@tiptap/react';

import { useTranslations } from '@/lib/i18n';

import { IS_VERSION_HISTORY_AVAILABLE } from './VersionPreviewContext';
import { getFragmentText, parsePreviewBudget } from './proposalPreviewContent';

interface UseRestoreProposalVersionOptions {
  proposalId: string;
  proposalData: unknown;
}

/**
 * Encapsulates the logic for restoring a proposal to a previous version.
 *
 * Handles extracting field values from the provided fragment contents and
 * persisting the restored proposal data via mutation.
 */
export function useRestoreProposalVersion({
  proposalId,
  proposalData,
}: UseRestoreProposalVersionOptions) {
  const t = useTranslations('decisions.proposals');
  const updateProposalMutation = trpc.decision.updateProposal.useMutation({
    onSuccess: () => {
      toast.success(t('restoreVersionSuccess'));
    },
    onError: (error) => {
      toast.error(t('restoreVersionError'), {
        description: error.message || t('unexpectedError'),
      });
    },
  });

  /**
   * Extracts field values from version preview fragment contents and merges
   * them with the current proposal data.
   */
  function buildRestoredProposalData(
    fragmentContents: Record<string, JSONContent | null>,
  ): { title: string; proposalData: ProposalData } {
    const currentProposalData = parseProposalData(proposalData);
    // Clamped to what the API accepts: versions predate the cap, and the
    // document is reverted before this is persisted, so a title the schema
    // rejects would leave the body restored and the metadata not.
    const nextTitle = getFragmentText(fragmentContents.title).slice(
      0,
      PROPOSAL_TITLE_MAX_LENGTH,
    );
    const nextCategory = normalizeProposalCategories(
      getFragmentText(fragmentContents.category),
    );
    const nextBudget = parsePreviewBudget(fragmentContents.budget);

    return {
      title: nextTitle,
      proposalData: {
        ...currentProposalData,
        collaborationDocId: currentProposalData.collaborationDocId,
        category: nextCategory,
        budget: nextBudget,
      },
    };
  }

  /**
   * Restores the proposal to the version whose fragment contents are given:
   * persists the extracted field values. Refuses while version history is
   * unavailable.
   *
   * Returns false without touching anything when the version's contents aren't
   * available — the preview arrives asynchronously, and reverting on an empty
   * map would blank the title, category and budget.
   */
  async function restoreVersion(
    fragmentContents: Record<string, JSONContent | null>,
  ): Promise<boolean> {
    // Hocuspocus cannot revert the document yet; persisting only the metadata
    // would pair one version's title with another version's body.
    if (!IS_VERSION_HISTORY_AVAILABLE) {
      toast.error(t('restoreVersionError'));
      return false;
    }

    if (Object.keys(fragmentContents).length === 0) {
      toast.error(t('versionStillLoading'), {
        description: t('versionPreviewWaitHint'),
      });
      return false;
    }

    const restoredData = buildRestoredProposalData(fragmentContents);

    await updateProposalMutation.mutateAsync({
      proposalId,
      data: restoredData,
    });

    return true;
  }

  return {
    restoreVersion,
  };
}
