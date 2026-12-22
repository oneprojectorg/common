'use client';

import { useUser } from '@/utils/UserProvider';
import { getLoginHref } from '@/utils/getLoginHref';
import { isJoinEligible } from '@/utils/isJoinEligible';
import { Button } from '@op/sense/Button';
import { Dialog, DialogContent } from '@op/sense/Dialog';
import { usePathname } from 'next/navigation';
import { useQueryState } from 'nuqs';
import { type ReactNode, Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { HeaderUserMenu } from '../SiteHeader';
import { ClaimAccountDialogBody } from './ClaimAccountDialogBody';

/**
 * "Join" flow for public decision processes: claims a full account for the
 * current visitor (see useClaimAccount) directly in a modal — email, then OTP,
 * then the promote onboarding at /start. Opened by JoinDecisionButton (the
 * header's replacement for "Log in" on public processes) via `?join=1`.
 *
 * Mounted only on public processes (the decision-view layout gates on the
 * viewer's submitProposals access) and only meaningful for logged-out and
 * anonymous visitors; a full account never sees the Join button and the modal
 * won't open for one.
 */

export const JoinAccountModal = () => {
  const { user } = useUser();
  const [join, setJoin] = useQueryState('join');

  const isOpen = isJoinEligible(user) && join === '1';

  const close = () => {
    void setJoin(null);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => (open ? null : close())}>
      <DialogContent className="sm:max-w-128">
        <JoinAccountModalContent close={close} />
      </DialogContent>
    </Dialog>
  );
};

/** Header button that opens the modal. Reads/writes `?join` via nuqs, so any
 * mount point must sit under a Suspense boundary (useSearchParams). */
export const JoinDecisionButton = ({
  ariaDescribedBy,
}: {
  /** Id of an element giving the bare "Join" label its context (a11y). */
  ariaDescribedBy?: string;
}) => {
  const t = useTranslations();
  const [, setJoin] = useQueryState('join');

  return (
    <Button
      aria-describedby={ariaDescribedBy}
      onClick={() => {
        void setJoin('1');
      }}
    >
      {t('auth.joinAction')}
    </Button>
  );
};

/**
 * Suspense fallback for JoinDecisionButton in the prerendered shell: a plain
 * link so the button works even before hydration (nuqs takes over after).
 */
export const JoinDecisionButtonFallback = () => {
  const t = useTranslations();

  // Same as ButtonLink: it renders an anchor, so tell base-ui it isn't a native
  // button and keep link semantics rather than its `role="button"`.
  return (
    <Button nativeButton={false} role={undefined} render={<a href="?join=1" />}>
      {t('auth.joinAction')}
    </Button>
  );
};

/**
 * Header account control: Join (account claim) for join-eligible visitors on
 * public processes, the avatar menu / Log in otherwise. Owns the eligibility
 * check and the Suspense treatment JoinDecisionButton's nuqs read requires, so
 * every header renders the same behavior.
 */
export const JoinOrUserMenu = ({
  canJoin,
  userMenuClassName,
}: {
  canJoin: boolean;
  /** Passed to HeaderUserMenu only — lets headers keep the avatar sm-gated
   * while Join stays visible at all widths. */
  userMenuClassName?: string;
}) => {
  const { user } = useUser();

  if (canJoin && isJoinEligible(user)) {
    return (
      <Suspense fallback={<JoinDecisionButtonFallback />}>
        <JoinDecisionButton />
      </Suspense>
    );
  }
  return <HeaderUserMenu className={userMenuClassName} />;
};

const JoinAccountModalContent = ({ close }: { close: () => void }) => {
  const t = useTranslations();
  // next/navigation (not the i18n router): the locale prefix must stay — the
  // promote-onboarding redirect and the locale-less /login route both need it.
  const pathname = usePathname();
  // Native anchor: /login is outside the [locale] tree, so a RAC link 404s at
  // /en/login (same as HeaderUserMenu).
  const loginHref = getLoginHref({ attempted: pathname });

  return (
    <ClaimAccountDialogBody
      // Return to this decision page after onboarding. Query params are
      // dropped deliberately: `join=1` must not re-open the modal on the way back.
      returnPath={pathname}
      title={t('decisions.joinPromptTitle')}
      description={t('decisions.joinPromptDescription')}
      afterContactFields={
        <p className="text-muted-foreground">
          {t.rich('auth.haveAccountPrompt', {
            login: (chunks: ReactNode) => (
              <a href={loginHref} className="underline">
                {chunks}
              </a>
            ),
          })}
        </p>
      }
      onBrowse={close}
    />
  );
};
