'use client';

import { NextIntlClientProvider, useLocale, useMessages } from 'next-intl';
import { type ReactNode, useMemo } from 'react';

import categoryTermMessages from './categoryTermMessages.json';

type Overlay = (typeof categoryTermMessages)['en'];

const overlayByLocale: Record<string, Overlay | undefined> =
  categoryTermMessages;

/**
 * Renders a decision's screens with the messages that call its categories
 * districts, where the decision does.
 *
 * TODO: a hardcoded match on one decision's slug. Per-process terminology
 * configuration should replace it.
 */
export function CategoryTermMessagesProvider({
  decisionSlug,
  children,
}: {
  decisionSlug: string | undefined;
  children: ReactNode;
}) {
  const locale = useLocale();
  const messages = useMessages();
  const overlay =
    decisionSlug === 'columbus' ? overlayByLocale[locale] : undefined;
  const mergedMessages = useMemo(
    () =>
      overlay && {
        ...messages,
        decisions: {
          ...messages.decisions,
          develop: { ...messages.decisions.develop, ...overlay.develop },
          proposals: { ...messages.decisions.proposals, ...overlay.proposals },
        },
      },
    [messages, overlay],
  );

  if (!mergedMessages) {
    return children;
  }

  return (
    <NextIntlClientProvider locale={locale} messages={mergedMessages}>
      {children}
    </NextIntlClientProvider>
  );
}
