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
import { trpc } from '@op/api/client';
import {
  isValidTypedPhoneNumber,
  normalizePhoneNumber,
} from '@op/common/client';
import { Alert, AlertTitle } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { createSBBrowserClient } from '@op/supabase/client';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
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
} from '../../AuthPanel';
import { useDecisionTranslation } from '../DecisionTranslationContext';
import { isValidEmail } from '../emailUtils';
import { ENROL_PARAM } from './enrolParam';
import type { VoterEnrolmentStep } from './voterEnrolmentAnalytics';

interface EnrolmentAuthStepProps {
  instanceId: string;
  onStepViewed: (step: VoterEnrolmentStep) => void;
  /** "Browse proposals for now": closes the dialog. */
  onBrowse: () => void;
}

/**
 * Welcome and sign-in: the public Join flow (JoinAccountModal) with the
 * decision's own welcome. Claims an account for the visitor with a one-time
 * code, then goes through the promote onboarding (name, terms) and back to
 * this page with `?enrol=1`, where the dialog reopens at the next step.
 */
export const EnrolmentAuthStep = ({
  instanceId,
  onStepViewed,
  onBrowse,
}: EnrolmentAuthStepProps) => {
  const t = useTranslations();
  const supabase = createSBBrowserClient();
  const {
    requestEmailCode,
    verifyEmailCode,
    requestPhoneCode,
    verifyPhoneCode,
  } = useClaimAccount();
  const smsEnabled = useFeatureFlag('sms-login') ?? false;
  // next/navigation keeps the locale prefix, which the onboarding redirect needs.
  const pathname = usePathname();
  const translation = useDecisionTranslation();
  const [instance] = trpc.decision.getInstance.useSuspenseQuery({
    instanceId,
  });

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState<AuthChannel>('email');
  const [token, setToken] = useState<string | undefined>();
  const [otpSent, setOtpSent] = useState(false);
  const [contactError, setContactError] = useState<string | undefined>();
  const [codeError, setCodeError] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const step: VoterEnrolmentStep = otpSent ? 'code' : 'welcome';
  useEffect(() => {
    onStepViewed(step);
  }, [step, onStepViewed]);

  const activeChannel = smsEnabled ? channel : 'email';
  const isPhone = activeChannel === 'phone';
  const contactIsValid = isPhone
    ? isValidTypedPhoneNumber(phone)
    : isValidEmail(email);

  const processName = translation?.name ?? instance.name;
  const processDescription =
    translation?.overviewDescription ??
    instance.instanceData?.overview?.description;

  // Back to this page once onboarding is done, flagged so the dialog reopens
  // where the voter left off.
  const returnPath = `${pathname}?${ENROL_PARAM}=1`;

  // KNOWN GAP (shared with JoinAccountModal): Google goes through the standard
  // auth callback, which enforces the invite-only allow-list, so an uninvited
  // public visitor is turned away there.
  const continueWithGoogle = async () => {
    const callbackUrl = new URL('/api/auth/callback', window.location.origin);
    callbackUrl.searchParams.set('redirect', getOnboardingPath(returnPath));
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

    // Left submitting on the way out, so the form can't be sent twice while
    // the page unloads.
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
        goToOnboarding(returnPath);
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
        goToOnboarding(returnPath);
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

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-center">
          {otpSent
            ? isPhone
              ? t('auth.checkTextsTitle')
              : t('auth.checkEmailTitle')
            : t.rich('decisions.voterEnrolment.welcomeTitle', {
                processName,
                bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi>,
              })}
        </DialogTitle>
        <DialogDescription className="text-center">
          {sentTo ??
            (processDescription ? (
              <bdi>{processDescription}</bdi>
            ) : (
              t('decisions.voterEnrolment.welcomeDescription')
            ))}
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
                void continueWithGoogle();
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
            <Button variant="link" onClick={onBrowse}>
              {t('Browse proposals for now')}
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  );
};
