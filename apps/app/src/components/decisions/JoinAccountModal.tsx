'use client';

import { codeFailureMessage } from '@/hooks/phoneAuth/failureMessage';
import {
  getClaimEmailErrorMessage,
  getClaimPhoneErrorMessage,
  getOnboardingPath,
  goToOnboarding,
  useClaimAccount,
} from '@/hooks/useClaimAccount';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useUser } from '@/utils/UserProvider';
import { isJoinEligible } from '@/utils/isJoinEligible';
import {
  isValidTypedPhoneNumber,
  normalizePhoneNumber,
} from '@op/common/client';
import { Alert, AlertTitle } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { createSBBrowserClient } from '@op/supabase/client';
import { usePathname } from 'next/navigation';
import { useQueryState } from 'nuqs';
import { type ReactNode, Suspense, useEffect, useRef, useState } from 'react';
import { LuCircleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  type AuthChannel,
  AuthCodeField,
  AuthCodeStepActions,
  AuthContactFields,
  AuthDivider,
  AuthGoogleButton,
  AuthSendCodeButton,
  CodeSentAnnouncement,
  codeSentToLabel,
  isValidOtpLength,
} from '../AuthPanel';
import { HeaderUserMenu } from '../SiteHeader';
import { isValidEmail } from './emailUtils';
import {
  type JoinTrigger,
  PENDING_ENGAGEMENT_PARAM,
  clearPendingEngagementProof,
  joinPromptKeys,
  parseJoinParam,
  withPendingEngagement,
} from './pendingEngagement';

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
  const [, setResume] = useQueryState(PENDING_ENGAGEMENT_PARAM);

  const trigger = parseJoinParam(join);
  const isOpen = isJoinEligible(user) && trigger !== null;

  const close = () => {
    clearPendingEngagementProof();
    void setJoin(null);
    void setResume(null);
  };

  // The browser back button and in-app navigation drop `?join` without
  // passing through close(), which would leave the carried proof armed for
  // the rest of the tab's life. Keyed on the URL trigger, not on `isOpen`:
  // a successful claim flips `isJoinEligible` before the full-page
  // navigation commits, and that closing must not disarm the proof the
  // round trip is carrying. The claim navigation itself skips React
  // cleanup, so the proof survives the legitimate flow.
  const hadTrigger = useRef(false);
  useEffect(() => {
    if (hadTrigger.current && trigger === null) {
      clearPendingEngagementProof();
    }
    hadTrigger.current = trigger !== null;
  }, [trigger]);
  useEffect(
    () => () => {
      if (hadTrigger.current) {
        clearPendingEngagementProof();
      }
    },
    [],
  );

  return (
    <Dialog open={isOpen} onOpenChange={(open) => (open ? null : close())}>
      <DialogContent className="sm:max-w-128">
        <JoinAccountModalContent trigger={trigger ?? 'generic'} close={close} />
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

const JoinAccountModalContent = ({
  trigger,
  close,
}: {
  trigger: JoinTrigger;
  close: () => void;
}) => {
  const t = useTranslations();
  const supabase = createSBBrowserClient();
  const {
    requestEmailCode,
    verifyEmailCode,
    requestPhoneCode,
    verifyPhoneCode,
  } = useClaimAccount();
  // Same flag the login screen gates its phone channel on, so the two agree
  // about whether SMS exists at all.
  const smsEnabled = useFeatureFlag('sms-login') ?? false;
  // next/navigation (not the i18n router): the locale prefix must stay — the
  // promote-onboarding redirect and the locale-less /login route both need it.
  const pathname = usePathname();
  // Read-only here; the modal's owner clears it on close. nuqs rather than
  // window.location so the render stays SSR-safe.
  const [pendingRaw] = useQueryState(PENDING_ENGAGEMENT_PARAM);

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState<'email' | 'phone'>('email');
  const [token, setToken] = useState<string | undefined>();
  const [otpSent, setOtpSent] = useState(false);
  const [contactError, setContactError] = useState<string | undefined>();
  const [codeError, setCodeError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  // With the flag off there is no phone channel to be on, even if a previous
  // render put us there.
  const activeChannel = smsEnabled ? channel : 'email';
  const isPhone = activeChannel === 'phone';

  const emailIsValid = isValidEmail(email);
  // People type `(415) 555-0132`. Validate what they meant, and send that.
  const phoneIsValid = isValidTypedPhoneNumber(phone);
  const contactIsValid = isPhone ? phoneIsValid : emailIsValid;

  // The path this decision page is returned to after onboarding. The `join`
  // param is dropped deliberately — it must not re-open the modal on the way
  // back — while a valid pending engagement is carried through so the replay
  // can apply it.
  const claimReturnPath = () => withPendingEngagement(pathname, pendingRaw);

  const goAfterClaim = () => {
    goToOnboarding(claimReturnPath());
  };

  // Google is a redirect flow, not an in-page OTP exchange, so it can't call
  // goAfterClaim itself — the destination has to travel as the callback's own
  // `redirect` param.
  //
  // KNOWN GAP: unlike requestEmailCode/requestPhoneCode (see useClaimAccount's
  // module doc), this goes through the standard /api/auth/callback, which
  // calls account.login and enforces the invite-only allow-list. A public,
  // uninvited visitor who picks "Continue with Google" here will be rejected
  // and their freshly-created account deleted — the exact gate the claim flow
  // exists to bypass. Left as-is per product decision; needs a claim-flow
  // equivalent (linkIdentity) before this is correct for public processes.
  const joinWithGoogle = async () => {
    const callbackUrl = new URL('/api/auth/callback', window.location.origin);
    callbackUrl.searchParams.set(
      'redirect',
      getOnboardingPath(claimReturnPath()),
    );
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callbackUrl.toString() },
    });
  };

  const submitContact = async () => {
    if (isSubmitting || !contactIsValid) {
      return;
    }

    setIsSubmitting(true);
    setContactError(undefined);

    // Deliberately left submitting through the success-navigation path so the
    // form can't be re-submitted while window.location is unloading the page.
    try {
      const result = isPhone
        ? await requestPhoneCode(phone, { mintAnonSession: true })
        : await requestEmailCode(email, { mintAnonSession: true });
      if (!result.ok) {
        setContactError(
          isPhone
            ? getClaimPhoneErrorMessage(result, t)
            : getClaimEmailErrorMessage(result, t),
        );
        setIsSubmitting(false);
        return;
      }
      if (!result.needsOtp) {
        goAfterClaim();
        return;
      }
      setOtpSent(true);
      setIsSubmitting(false);
    } catch {
      setContactError(
        isPhone
          ? t('onboarding.phoneCodeNotSentError')
          : t('onboarding.emailCodeNotSentError'),
      );
      setIsSubmitting(false);
    }
  };

  const submitToken = async () => {
    if (!token || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setContactError(undefined);
    setCodeError(undefined);

    try {
      const result = isPhone
        ? await verifyPhoneCode({ phone, token })
        : await verifyEmailCode({ email, token });
      if (result.ok) {
        goAfterClaim();
        return;
      }
      setCodeError(codeFailureMessage(result.reason, t));
    } catch {
      setCodeError(t('auth.verifyCodeError'));
    }
    setIsSubmitting(false);
  };

  const changeToken = (next: string) => {
    setToken(next);
    setCodeError(undefined);
  };

  const goBack = () => {
    setOtpSent(false);
    setToken(undefined);
    setContactError(undefined);
    setCodeError(undefined);
  };

  const resendCode = () => {
    setToken(undefined);
    setCodeError(undefined);
    void submitContact();
  };

  const switchChannel = (next: AuthChannel) => {
    setChannel(next);
    setContactError(undefined);
    setCodeError(undefined);
    setEmail('');
    setPhone('');
  };

  // Native anchor: /login is outside the [locale] tree, so a RAC link 404s at
  // /en/login (same as HeaderUserMenu). The pending engagement rides along as
  // the claim paths carry it — an existing-account user who clicked Like must
  // not lose the action by choosing Log in. Their proof is already saved, so
  // the replay applies once they are back.
  const loginHref = `/login?redirect=${encodeURIComponent(
    withPendingEngagement(pathname, pendingRaw),
  )}`;

  const sentTo = otpSent
    ? codeSentToLabel(t, { isPhone, phone: normalizePhoneNumber(phone), email })
    : undefined;

  return (
    <>
      {/* DialogContent renders the dismiss X; DialogTitle names the dialog. */}
      <DialogHeader>
        <DialogTitle className="text-center">
          {otpSent
            ? isPhone
              ? t('auth.checkTextsTitle')
              : t('auth.checkEmailTitle')
            : t(joinPromptKeys(trigger).title)}
        </DialogTitle>
        <DialogDescription className="text-center">
          {sentTo ?? t(joinPromptKeys(trigger).description)}
        </DialogDescription>
      </DialogHeader>

      <CodeSentAnnouncement sentTo={sentTo} />

      <div className="flex flex-col gap-4 px-6 py-4">
        {otpSent && contactError ? (
          <Alert variant="destructive">
            <LuCircleAlert />
            <AlertTitle>{contactError}</AlertTitle>
          </Alert>
        ) : null}

        {otpSent ? (
          <AuthCodeField
            channel={activeChannel}
            value={token}
            isDisabled={isSubmitting}
            error={codeError}
            onChange={changeToken}
            onSubmit={submitToken}
          />
        ) : (
          <>
            <AuthGoogleButton
              onPress={() => {
                void joinWithGoogle();
              }}
            />
            <AuthDivider />
            <AuthContactFields
              smsEnabled={smsEnabled}
              value={activeChannel}
              onValueChange={switchChannel}
              email={{
                value: email,
                isDisabled: isSubmitting,
                error: isPhone ? undefined : contactError,
                onChange: setEmail,
                onSubmit: () => {
                  void submitContact();
                },
              }}
              phone={{
                value: phone,
                isDisabled: isSubmitting,
                error: isPhone ? contactError : undefined,
                onChange: setPhone,
                onSubmit: () => {
                  void submitContact();
                },
              }}
              isTriggersDisabled={isSubmitting}
            />
            <p className="text-muted-foreground">
              {t.rich('auth.haveAccountPrompt', {
                login: (chunks: ReactNode) => (
                  <a href={loginHref} className="underline">
                    {chunks}
                  </a>
                ),
              })}
            </p>
          </>
        )}
      </div>

      <DialogFooter className="flex-col sm:flex-col">
        {otpSent ? (
          <AuthCodeStepActions
            isVerifyDisabled={!isValidOtpLength(token, activeChannel)}
            isLoading={isSubmitting}
            canSwitchChannel={smsEnabled}
            onVerify={() => {
              void submitToken();
            }}
            onResend={resendCode}
            onBack={goBack}
          />
        ) : (
          <>
            <AuthSendCodeButton
              isPhone={isPhone}
              isLoading={isSubmitting}
              isDisabled={isSubmitting || !contactIsValid}
              onSubmit={() => {
                void submitContact();
              }}
            />
            <Button variant="link" onClick={close}>
              {t('Browse proposals for now')}
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
};
