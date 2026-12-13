import type { Button } from '@op/sense/Button';
import type { ComponentProps, ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from './index';

/** A `ButtonLink` that opens in a new tab and tells screen readers so. */
export function ExternalLinkButton({
  href,
  children,
  ...props
}: Pick<
  ComponentProps<typeof Button>,
  'variant' | 'size' | 'className' | 'onClick'
> & {
  href: string;
  children: ReactNode;
}) {
  const t = useTranslations();

  return (
    <ButtonLink {...props} href={href} target="_blank" rel="noreferrer">
      {children}
      <span className="sr-only"> {t('shell.newTabHint')}</span>
    </ButtonLink>
  );
}
