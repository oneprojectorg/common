'use client';

import { codeFailureMessage } from '@/hooks/phoneAuth/failureMessage';
import {
  getClaimEmailErrorMessage,
  getClaimPhoneErrorMessage,
  getOnboardingPath,
  goToOnboarding,
  useClaimAccount,
} from '@/hooks/useClaimAccount';
import { useCompleteOnboarding } from '@/hooks/useCompleteOnboarding';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { getLoginHref } from '@/utils/getLoginHref';
import {
  isSafeRedirectPath,
  isValidTypedPhoneNumber,
  normalizePhoneNumber,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { Alert, AlertTitle } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { createSBBrowserClient } from '@op/supabase/client';
import { type ReactNode, useState } from 'react';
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
import { PolicyConsentField } from '../PolicyConsent';
import { isValidEmail } from './emailUtils';

/**
 * What follows a successful claim. `onboarding` goes through the promote
 * onboarding at /start (personal details, then the policies) and back to
 * `returnPath`. `return` completes the account here, with the policies
 * agreed to on this screen, and goes straight back: the profile keeps its
 * generated name. Google always goes through onboarding, since its redirect
 * cannot complete the account in this page; with `return` that onboarding is
 * the policies alone.
 */
type AfterClaim = 'onboarding' | 'return';

interface ClaimAccountDialogBodyProps {
  /** Where the voter lands once their account is claimed. */
  returnPath: string;
  /** Defaults to `onboarding`. */
  afterClaim?: AfterClaim;
  /** The first screen's title; the code screen names the channel instead. */
  title: ReactNode;
  /** The first screen's description; the code screen says where the code went. */
  description: ReactNode;
  /** "Browse proposals for now": closes the dialog. */
  onBrowse: () => void;
  /** Which screen is showing, for analytics. */
  onScreenChange?: (screen: 'contact' | 'code') => void;
}

/**
 * The public Join flow's body: claims a full account for the current visitor
 * (see useClaimAccount) with a one-time code sent by email or SMS, or with
 * Google, then goes through the promote onboarding and back to `returnPath`.
 * Shared by the header's Join modal and the voter enrolment dialog, so a fix
 * to the claim flow lands once.
 */
export const ClaimAccountDialogBody = ({
  returnPath,
  afterClaim = 'onboarding',
  title,
  description,
  onBrowse,
  onScreenChange,
}: ClaimAccountDialogBodyProps) => {
  const t = useTranslations();
  const flow = useClaimAccountFlow({ returnPath, afterClaim, onScreenChange });
  const { otpSent, isPhone, isSubmitting, activeChannel, smsEnabled } = flow;
  // The claim flow is for a visitor with no account: it refuses a contact
  // that already has one. A returning voter signs in instead, and comes
  // back to the same place. Native anchor: /login is outside the [locale]
  // tree, so a RAC link 404s at /en/login (same as HeaderUserMenu).
  const loginHref = getLoginHref({ attempted: returnPath });

  return (
    <>
      {/* DialogContent renders the dismiss X; DialogTitle names the dialog. */}
      <DialogHeader>
        <DialogTitle className="text-center">
          {otpSent
            ? isPhone
              ? t('auth.checkTextsTitle')
              : t('auth.checkEmailTitle')
            : title}
        </DialogTitle>
        <DialogDescription className="text-center">
          {flow.sentTo ?? description}
        </DialogDescription>
      </DialogHeader>

      <CodeSentAnnouncement sentTo={flow.sentTo} />

      <div className="flex flex-col gap-4 px-6 py-4">
        {otpSent && flow.contactError ? (
          <Alert variant="destructive">
            <LuCircleAlert />
            <AlertTitle>{flow.contactError}</AlertTitle>
          </Alert>
        ) : null}

        {otpSent ? (
          <AuthCodeField
            channel={activeChannel}
            value={flow.token}
            isDisabled={isSubmitting}
            error={flow.codeError}
            onChange={flow.changeToken}
            onSubmit={flow.submitToken}
          />
        ) : (
          <>
            <AuthGoogleButton
              onPress={() => {
                void flow.continueWithGoogle();
              }}
            />
            <AuthDivider />
            <AuthContactFields
              smsEnabled={smsEnabled}
              value={activeChannel}
              onValueChange={flow.switchChannel}
              email={{
                value: flow.email,
                isDisabled: isSubmitting,
                error: isPhone ? undefined : flow.contactError,
                onChange: flow.setEmail,
                onSubmit: () => {
                  void flow.submitContact();
                },
              }}
              phone={{
                value: flow.phone,
                isDisabled: isSubmitting,
                error: isPhone ? flow.contactError : undefined,
                onChange: flow.setPhone,
                onSubmit: () => {
                  void flow.submitContact();
                },
              }}
              isTriggersDisabled={isSubmitting}
            />
            {flow.needsConsent ? (
              <PolicyConsentField
                checked={flow.hasAgreed}
                disabled={isSubmitting}
                onCheckedChange={flow.setHasAgreed}
              />
            ) : null}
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
            isVerifyDisabled={!isValidOtpLength(flow.token, activeChannel)}
            isLoading={isSubmitting}
            canSwitchChannel={smsEnabled}
            onVerify={() => {
              void flow.submitToken();
            }}
            onResend={flow.resendCode}
            onBack={flow.goBack}
          />
        ) : (
          <>
            <AuthSendCodeButton
              isPhone={isPhone}
              isLoading={isSubmitting}
              isDisabled={!flow.canSendCode}
              onSubmit={() => {
                void flow.submitContact();
              }}
            />
            <Button variant="link" onClick={onBrowse}>
              {t('Browse proposals for now')}
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
};

/** The claim flow's state and transitions: contact, then code, then what follows the claim. */
const useClaimAccountFlow = ({
  returnPath,
  afterClaim,
  onScreenChange,
}: Pick<ClaimAccountDialogBodyProps, 'returnPath' | 'onScreenChange'> & {
  afterClaim: AfterClaim;
}) => {
  const t = useTranslations();
  const supabase = createSBBrowserClient();
  const {
    requestEmailCode,
    verifyEmailCode,
    requestPhoneCode,
    verifyPhoneCode,
  } = useClaimAccount();
  const completeOnboarding = useCompleteOnboarding();
  // Same flag the login screen gates its phone channel on, so the two agree
  // about whether SMS exists at all.
  const smsEnabled = useFeatureFlag('sms-login') ?? false;

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState<AuthChannel>('email');
  const [token, setToken] = useState<string | undefined>();
  const [otpSent, setOtpSentState] = useState(false);
  const [contactError, setContactError] = useState<string | undefined>();
  const [codeError, setCodeError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasAgreed, setHasAgreed] = useState(false);
  // Onboarding collects the policies on its own screen; a claim that returns
  // here agrees to them before the code is sent.
  const needsConsent = afterClaim === 'return';

  const setOtpSent = (sent: boolean) => {
    setOtpSentState(sent);
    onScreenChange?.(sent ? 'code' : 'contact');
  };

  // With the flag off there is no phone channel to be on, even if a previous
  // render put us there.
  const activeChannel: AuthChannel = smsEnabled ? channel : 'email';
  const isPhone = activeChannel === 'phone';

  // People type `(415) 555-0132`. Validate what they meant, and send that.
  const contactIsValid = isPhone
    ? isValidTypedPhoneNumber(phone)
    : isValidEmail(email);
  const canSendCode = contactIsValid && (!needsConsent || hasAgreed);

  // Google is a redirect flow, not an in-page OTP exchange, so the
  // destination has to travel as the callback's own `redirect` param.
  //
  // KNOWN GAP: unlike requestEmailCode/requestPhoneCode (see useClaimAccount's
  // module doc), this goes through the standard /api/auth/callback, which
  // calls account.login and enforces the invite-only allow-list. A public,
  // uninvited visitor who picks "Continue with Google" here will be rejected
  // and their freshly-created account deleted — the exact gate the claim flow
  // exists to bypass. Left as-is per product decision; needs a claim-flow
  // equivalent (linkIdentity) before this is correct for public processes.
  const continueWithGoogle = async () => {
    const callbackUrl = new URL('/api/auth/callback', window.location.origin);
    callbackUrl.searchParams.set(
      'redirect',
      getOnboardingPath(returnPath, {
        personalDetails: afterClaim === 'onboarding',
      }),
    );
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callbackUrl.toString() },
    });
  };

  // The account is claimed: finish as `afterClaim` says. Both ends leave the
  // page, so `isSubmitting` stays on; a failure to complete the account
  // reports where the voter is and lets them try again.
  const finishClaim = async (setError: (message: string) => void) => {
    if (afterClaim === 'onboarding') {
      goToOnboarding(returnPath);
      return;
    }
    try {
      await completeOnboarding();
    } catch (error) {
      logger.error('claim: completing the account failed', { error });
      setError(t("That didn't work"));
      setIsSubmitting(false);
      return;
    }
    window.location.assign(isSafeRedirectPath(returnPath) ? returnPath : '/');
  };

  const submitContact = async () => {
    // Enter in the contact field lands here too, so the gate is the flow's.
    if (isSubmitting || !canSendCode) {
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
        await finishClaim(setContactError);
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
        await finishClaim(setCodeError);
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

  const sentTo = otpSent
    ? codeSentToLabel(t, { isPhone, phone: normalizePhoneNumber(phone), email })
    : undefined;

  return {
    email,
    phone,
    token,
    otpSent,
    contactError,
    codeError,
    isSubmitting,
    hasAgreed,
    smsEnabled,
    activeChannel,
    isPhone,
    needsConsent,
    canSendCode,
    sentTo,
    setEmail,
    setPhone,
    setHasAgreed,
    continueWithGoogle,
    submitContact,
    submitToken,
    changeToken,
    goBack,
    resendCode,
    switchChannel,
  };
};
