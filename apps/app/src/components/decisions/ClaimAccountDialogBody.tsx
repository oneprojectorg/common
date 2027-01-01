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
  getSafeRedirectPath,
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
 * `return` completes the account here, keeping the generated name. Google
 * always goes through onboarding; with `return`, for the policies alone.
 */
type AfterClaim = 'onboarding' | 'return';

interface ClaimAccountDialogBodyProps {
  returnPath: string;
  afterClaim?: AfterClaim;
  /** First screen only; the code screen has its own. */
  title: ReactNode;
  /** First screen only; the code screen has its own. */
  description: ReactNode;
  onBrowse: () => void;
  onScreenChange?: (screen: 'contact' | 'code') => void;
}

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
  // A contact that already has an account signs in instead. Native anchor:
  // /login is outside the [locale] tree, so a RAC link 404s.
  const loginHref = getLoginHref({ attempted: returnPath });

  return (
    <>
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
        {!otpSent && flow.googleError ? (
          <Alert variant="destructive">
            <LuCircleAlert />
            <AlertTitle>{flow.googleError}</AlertTitle>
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

const useClaimAccountFlow = ({
  returnPath,
  afterClaim,
  onScreenChange,
}: Pick<ClaimAccountDialogBodyProps, 'returnPath' | 'onScreenChange'> & {
  afterClaim: AfterClaim;
}) => {
  const t = useTranslations();
  const {
    requestEmailCode,
    verifyEmailCode,
    requestPhoneCode,
    verifyPhoneCode,
    linkGoogle,
  } = useClaimAccount();
  const completeOnboarding = useCompleteOnboarding();
  const smsEnabled = useFeatureFlag('sms-login') ?? false;

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState<AuthChannel>('email');
  const [token, setToken] = useState<string | undefined>();
  const [otpSent, setOtpSentState] = useState(false);
  const [contactError, setContactError] = useState<string | undefined>();
  const [googleError, setGoogleError] = useState<string | undefined>();
  const [codeError, setCodeError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasAgreed, setHasAgreed] = useState(false);
  // Onboarding asks for the policies on its own screen.
  const needsConsent = afterClaim === 'return';

  // A resent code stays on the same screen, so only changes are reported.
  const setOtpSent = (sent: boolean) => {
    setOtpSentState(sent);
    if (sent !== otpSent) {
      onScreenChange?.(sent ? 'code' : 'contact');
    }
  };

  const activeChannel: AuthChannel = smsEnabled ? channel : 'email';
  const isPhone = activeChannel === 'phone';

  const contactIsValid = isPhone
    ? isValidTypedPhoneNumber(phone)
    : isValidEmail(email);
  const canSendCode = contactIsValid && (!needsConsent || hasAgreed);

  const continueWithGoogle = async () => {
    if (isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setGoogleError(undefined);
    // Stays submitting on success, as the page leaves for Google.
    const result = await linkGoogle({
      redirect: getOnboardingPath(returnPath, {
        personalDetails: afterClaim === 'onboarding',
      }),
      mintAnonSession: true,
    }).catch(() => null);
    if (result?.ok) {
      return;
    }
    if (!result?.alreadySignedIn) {
      logger.error('claim: linkGoogle failed', { code: result?.code });
    }
    setGoogleError(
      result?.alreadySignedIn
        ? t('onboarding.alreadySignedInError')
        : t('onboarding.googleLinkError'),
    );
    setIsSubmitting(false);
  };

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
    window.location.assign(getSafeRedirectPath(returnPath) ?? '/');
  };

  const submitContact = async () => {
    // Enter in the contact field bypasses the disabled button.
    if (isSubmitting || !canSendCode) {
      return;
    }

    setIsSubmitting(true);
    setContactError(undefined);

    // Stays submitting on success, so the form can't resubmit while the page
    // unloads.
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
    googleError,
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
