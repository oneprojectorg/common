'use client';

import { trpc } from '@op/api/client';

import { useTranslations } from '@/lib/i18n';

import { useAuthorName } from '../useAuthorName';

export function useCollabUserName({
  processInstanceId,
  profileName,
}: {
  processInstanceId: string;
  profileName: string | null | undefined;
}): string {
  const t = useTranslations();
  const formatAuthorName = useAuthorName();
  const [visibility] = trpc.decision.getMyProcessVisibility.useSuspenseQuery({
    processInstanceId,
  });

  return (
    formatAuthorName({
      name: profileName,
      participantNumber: visibility.participantNumber,
    }) ?? t('decisions.proposals.anonymousAuthor')
  );
}
