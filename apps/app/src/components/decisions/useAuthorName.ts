import { useCallback } from 'react';

import { useTranslations } from '@/lib/i18n';

export type NamedAuthor = {
  name?: string | null;
  participantNumber?: number | null;
};

export type AuthorNameFormatter = (
  author: NamedAuthor | null | undefined,
) => string | null;

export const useAuthorName = (): AuthorNameFormatter => {
  const t = useTranslations('settings');
  return useCallback(
    (author) => {
      if (typeof author?.participantNumber === 'number') {
        return t('participantLabel', { number: author.participantNumber });
      }
      return author?.name || null;
    },
    [t],
  );
};
