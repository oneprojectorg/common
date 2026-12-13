import { Button } from '@op/sense/Button';
import type { ComponentProps } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

type ButtonLinkProps = Omit<
  ComponentProps<typeof Button>,
  'render' | 'nativeButton' | 'role'
> & {
  href: ComponentProps<typeof Link>['href'];
} & Pick<ComponentProps<typeof Link>, 'download'> &
  (
    | { external: true; target?: never; rel?: never }
    | ({ external?: false } & Pick<
        ComponentProps<typeof Link>,
        'target' | 'rel'
      >)
  );

/**
 * A sense `Button` that renders as a locale-aware `Link` — the button-styled
 * anchor. Inherits every `Button` prop
 * (`variant`, `size`, `loading`, …); `href` plus the anchor props `target`,
 * `rel`, and `download` are forwarded to the i18n `Link`.
 *
 * `external` opens a new tab and tells screen readers so. A bare
 * `target="_blank"` stays silent, for a link that only downloads a file.
 *
 * This navigates, so it stays a link: `nativeButton={false}` tells base-ui the
 * rendered element isn't a `<button>` (it was warning, and putting an invalid
 * `type="button"` on the anchor), and `role={undefined}` drops the `role="button"`
 * base-ui swaps in — which would announce it as a button and take it out of the
 * screen reader's links list.
 */
export const ButtonLink = ({
  href,
  target,
  rel,
  download,
  external = false,
  children,
  ...props
}: ButtonLinkProps) => {
  return (
    <Button
      nativeButton={false}
      role={undefined}
      render={
        <Link
          href={href}
          target={external ? '_blank' : target}
          rel={external ? 'noreferrer' : rel}
          download={download}
        />
      }
      {...props}
    >
      {children}
      {external && <NewTabHint />}
    </Button>
  );
};

const NewTabHint = () => {
  const t = useTranslations();

  return <span className="sr-only"> {t('shell.newTabHint')}</span>;
};
