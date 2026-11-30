'use client';

import {
  type AbstractIntlMessages,
  NextIntlClientProvider,
  useLocale,
  useMessages,
} from 'next-intl';
import { type ReactNode, useMemo } from 'react';

import categoryTermMessages from './categoryTermMessages.json';

const overlayByLocale: Record<string, AbstractIntlMessages | undefined> =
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
  if (decisionSlug !== 'columbus') {
    return children;
  }

  return <DistrictMessagesProvider>{children}</DistrictMessagesProvider>;
}

function DistrictMessagesProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const messages = useMessages();
  const mergedMessages = useMemo(() => {
    const merged = { ...messages };
    overlayMessages({
      target: merged,
      overlay: overlayByLocale[locale] ?? {},
    });
    return merged;
  }, [locale, messages]);

  return (
    <NextIntlClientProvider locale={locale} messages={mergedMessages}>
      {children}
    </NextIntlClientProvider>
  );
}

/** Writes `overlay` into `target`, copying each namespace on the way down. */
function overlayMessages({
  target,
  overlay,
}: {
  target: AbstractIntlMessages;
  overlay: AbstractIntlMessages;
}) {
  for (const [key, value] of Object.entries(overlay)) {
    const current = target[key];

    if (typeof value === 'string' || typeof current !== 'object') {
      target[key] = value;
      continue;
    }

    const copy = { ...current };
    overlayMessages({ target: copy, overlay: value });
    target[key] = copy;
  }
}
