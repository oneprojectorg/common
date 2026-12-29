'use client';

import type { PhoneCodeResult } from '@/hooks/phoneAuth/types';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { usePhoneLoginFlow } from '@/hooks/usePhoneLoginFlow';
import {
  RESEND_COOLDOWN_SECONDS,
  useResendCooldown,
} from '@/hooks/useResendCooldown';
import { getRefusedSendMessage, getResendWait } from '@/utils/getResendWait';
import { trpc } from '@op/api/client';
import { getSafeRedirectPath } from '@op/common/client';
import { APP_NAME, OPURLConfig } from '@op/core';
import { useAuthUser, useMount } from '@op/hooks';
import { Alert, AlertTitle } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import { SocialLinks } from '@op/sense/SocialLinks';
import { createSBBrowserClient } from '@op/supabase/client';
import { useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { LuCircleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { WaitlistSignup } from '@/components/WaitlistSignup';

import {
  type AuthChannel,
  AuthCodeField,
  AuthCodeStepActions,
  AuthContactFields,
  AuthDivider,
  AuthGoogleButton,
  AuthPanelShell,
  AuthSendCodeButton,
  CodeSentAnnouncement,
  codeSentToLabel,
  isValidOtpLength,
  useAuthPanelStore,
} from './AuthPanel';
import { CommonLogo } from './CommonLogo';
import { isValidEmail } from './decisions/emailUtils';

/** Which of the four screens the panel is showing. */
type LoginStep = 'phone-code' | 'phone-number' | 'email-address' | 'email-code';

/**
 * Standard login / signup panel.
 *
 * The anonymous-account upgrade flow ("link mode") lives in LinkAccountPanel;
 * login/page.tsx routes there when the visitor is anonymous. This component
 * only handles signing into / creating a normal account.
 */
export const LoginPanel = () => {
  const supabase = createSBBrowserClient();
  const t = useTranslations();

  const { mounted } = useMount();
  const searchParams = useSearchParams();
  const error = searchParams.get('error');
  const isSignup = searchParams.get('signup');
  const redirectParam = getSafeRedirectPath(searchParams.get('redirect'));

  const {
    email,
    setEmail,
    token,
    setToken,
    tokenError,
    setTokenError,
    loginSuccess,
    setLoginSuccess,
    channel,
    setChannel,
    phone,
    setPhone,
    phoneCodeSent,
    clearPhoneFlow,
  } = useAuthPanelStore();

  // Stays true after a successful verify, so the button cannot be pressed
  // again while the page unloads.
  const [isSubmitting, setIsSubmitting] = useState(false);

  /** Lands the visitor wherever the email flow would have landed them. */
  const finishSignIn = useCallback(() => {
    // The phone fields persist, so without this the next visit to /login in
    // this tab opens on a code field for a code already spent.
    clearPhoneFlow();

    if (redirectParam !== null) {
      window.location.href = redirectParam;
    } else {
      window.location.reload();
    }
  }, [redirectParam, clearPhoneFlow]);

  const phoneFlow = usePhoneLoginFlow({ onSignedIn: () => finishSignIn() });

  // Off hides the option entirely, so the panel is the email-only one it was
  // before. GoTrue answers the browser directly, so this is the only check on
  // the request itself. The same flag is read again on the server, where it
  // decides whether a verified number grants membership.
  const smsLoginEnabled = useFeatureFlag('sms-login');

  // The channel every branch below agrees on.
  //
  // `channel` is restored from sessionStorage, and `useFeatureFlag` reads as
  // off until PostHog resolves. So a returning phone visitor arrives with the
  // flag off and the channel set to phone on every production reload. Deriving
  // one value keeps the rendered
  // field and the submit button from disagreeing; when they disagreed, the
  // panel showed the email field behind a button that only a valid phone
  // number could enable, and neither channel could sign in.
  const activeChannel = smsLoginEnabled ? channel : 'email';

  // Which of the four screens the panel is on.
  //
  // The same question was being asked in four places — the two render
  // branches, the submit button's `disabled`, and its `onClick` — each with
  // its own nesting. They disagreed once already, and the panel became
  // unusable. Deriving it once means a disagreement is no longer expressible.
  const step: LoginStep =
    activeChannel === 'phone'
      ? phoneCodeSent
        ? 'phone-code'
        : 'phone-number'
      : loginSuccess
        ? 'email-code'
        : 'email-address';

  const isPhone = activeChannel === 'phone';
  const isCodeStep = step === 'phone-code' || step === 'email-code';

  const sentTo = isCodeStep
    ? codeSentToLabel(t, { isPhone, phone: phoneFlow.normalized, email })
    : undefined;

  const handleLogin = async () => {
    const callbackUrl = new URL('/api/auth/callback', location.origin);

    if (redirectParam !== null) {
      callbackUrl.searchParams.set('redirect', redirectParam);
    }

    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: callbackUrl.toString(),
      },
    });
  };

  const {
    data: user,
    refetch: refetchUser,
    isFetching: isRefetchingUser,
  } = useAuthUser({
    // This is important otherwise we get a loop of refetching
    enabled: false,
  });

  const resendCooldown = useResendCooldown();

  const login = trpc.account.login.useQuery(
    {
      email,
      usingOAuth: false,
    },
    {
      enabled: false,
      staleTime: 0,
      initialData: false,
    },
  );

  const refusedSend = getResendWait(login.error);
  const loginError = refusedSend ? null : login.error;
  const isWaitOver =
    !!refusedSend?.retryAfterSeconds && resendCooldown.secondsLeft === 0;
  const emailSendError = isWaitOver
    ? undefined
    : getRefusedSendMessage({ failure: login.error, t });

  const combinedError = (loginError?.message || error) ?? undefined;

  const emailIsValid = isValidEmail(email);

  const requestEmailCode = () => {
    void login.refetch().then(({ data, isSuccess, error: sendFailure }) => {
      if (isSuccess && data) {
        setLoginSuccess(true);
        resendCooldown.start(RESEND_COOLDOWN_SECONDS.email);
        return;
      }
      const wait = getResendWait(sendFailure)?.retryAfterSeconds;
      if (wait) {
        resendCooldown.start(wait);
      }
    });
  };

  const requestPhoneCode = (
    send: () => Promise<PhoneCodeResult | undefined>,
  ) => {
    void send().then((result) => {
      if (result?.ok) {
        resendCooldown.start(RESEND_COOLDOWN_SECONDS.phone);
      } else if (result?.retryAfterSeconds) {
        resendCooldown.start(result.retryAfterSeconds);
      }
    });
  };

  const handleTokenSubmit = useCallback(async (): Promise<boolean> => {
    if (!token) {
      return false;
    }

    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'email',
    });

    if (data.user && data.session && data.user.role === 'authenticated') {
      finishSignIn();
      return true;
    }
    setTokenError(error?.message ?? t('auth.verifyCodeError'));
    return false;
  }, [email, token, supabase, finishSignIn, setTokenError, t]);

  const sendError = isPhone ? phoneFlow.error : emailSendError;

  const codeError = isCodeStep
    ? isPhone
      ? phoneFlow.codeError
      : tokenError
    : undefined;

  const changeToken = (next: string) => {
    setToken(next);
    if (isPhone) {
      phoneFlow.clearCodeError();
    } else {
      setTokenError(undefined);
    }
  };

  const isRequestLoading = isPhone ? phoneFlow.isLoading : login.isFetching;
  const isLoading = isSubmitting || isRequestLoading;

  const verifyCode = async () => {
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    let isSignedIn = false;
    try {
      isSignedIn = isPhone
        ? await phoneFlow.submitCode()
        : await handleTokenSubmit();
    } finally {
      if (!isSignedIn) {
        setIsSubmitting(false);
      }
    }
  };

  const resendCode = () => {
    if (isPhone) {
      requestPhoneCode(phoneFlow.resend);
    } else {
      setToken(undefined);
      setTokenError(undefined);
      requestEmailCode();
    }
  };

  const backToContact = () => {
    resendCooldown.reset();
    if (isPhone) {
      phoneFlow.changeNumber();
    } else {
      setLoginSuccess(false);
      setToken(undefined);
      setTokenError(undefined);
    }
  };

  const switchChannel = (next: AuthChannel) => {
    resendCooldown.reset();
    if (isPhone) {
      phoneFlow.changeNumber();
    } else {
      setLoginSuccess(false);
      setToken(undefined);
    }
    setChannel(next);
    setEmail('');
    setPhone('');
    setTokenError(undefined);
  };

  if (!mounted) {
    return null;
  }

  const isConnectionError = user?.error?.name === 'AuthRetryableFetchError';
  const isErrorState = !!loginError || !!combinedError;

  const title = (() => {
    if (isConnectionError) {
      return t('Connection issue');
    }
    if (loginError || error) {
      if (
        combinedError?.includes('invite') ||
        combinedError?.includes('waitlist')
      ) {
        return t('auth.waitlistTitle');
      }
      return t('auth.errorTitle');
    }
    if (isCodeStep) {
      return isPhone ? t('auth.checkTextsTitle') : t('auth.checkEmailTitle');
    }
    if (isSignup) {
      return t('auth.signUpHeading', { appName: APP_NAME });
    }
    return (
      <div className="flex flex-col gap-2">
        <span className="font-sans text-base font-normal tracking-normal text-muted-foreground">
          {t('auth.welcomeHeading')}
        </span>
        <span>
          <CommonLogo className="h-8 w-auto" />
        </span>
      </div>
    );
  })();

  const subtitle = (() => {
    if (isConnectionError) {
      return t('auth.offlineError', { appName: APP_NAME });
    }
    if (combinedError) {
      return <span>{combinedError}</span>;
    }
    if (isCodeStep) {
      return sentTo;
    }
    return t('auth.marketingTagline');
  })();

  return (
    <AuthPanelShell title={title} subtitle={subtitle}>
      <CodeSentAnnouncement sentTo={sentTo} />

      {!isConnectionError && !isErrorState && (
        <div className="flex flex-col gap-8">
          {isCodeStep && sendError ? (
            <Alert variant="destructive">
              <LuCircleAlert />
              <AlertTitle>{sendError}</AlertTitle>
            </Alert>
          ) : null}

          {!isCodeStep && (
            <>
              <AuthGoogleButton onPress={handleLogin} />
              <AuthDivider />
            </>
          )}

          {isCodeStep ? (
            <AuthCodeField
              channel={activeChannel}
              value={token}
              // Not isLoading: disabling the field on submit drops its focus,
              // so a rejected email code would need a click to retype.
              isDisabled={isRequestLoading}
              error={codeError}
              onChange={changeToken}
              onSubmit={verifyCode}
            />
          ) : (
            <AuthContactFields
              smsEnabled={smsLoginEnabled}
              value={activeChannel}
              onValueChange={switchChannel}
              isTriggersDisabled={isLoading}
              email={{
                value: email,
                isDisabled: isLoading,
                error: sendError,
                onChange: setEmail,
                onSubmit: requestEmailCode,
              }}
              phone={{
                value: phone,
                isDisabled: phoneFlow.isSending,
                error: sendError,
                onChange: setPhone,
                onSubmit: () => {
                  requestPhoneCode(phoneFlow.requestCode);
                },
              }}
            />
          )}
        </div>
      )}

      <section className="flex flex-col gap-6">
        {!isErrorState ? (
          isConnectionError ? (
            <Button
              onClick={() => {
                void refetchUser().then(({ data }) => {
                  if (data && data.user) {
                    window.location.reload();
                  }
                });
              }}
            >
              {isRefetchingUser ? (
                <div className="m-0.5 aspect-square w-5 animate-spin rounded-full border-2 border-b-0 border-input" />
              ) : (
                t('Try again')
              )}
            </Button>
          ) : isCodeStep ? (
            <div className="flex flex-col gap-2">
              <AuthCodeStepActions
                // Email leaves an empty field enabled; handleTokenSubmit no-ops instead.
                isVerifyDisabled={
                  isPhone
                    ? !isValidOtpLength(token, activeChannel)
                    : !!token && !isValidOtpLength(token, activeChannel)
                }
                isLoading={isLoading}
                canSwitchChannel={smsLoginEnabled}
                resendSecondsLeft={resendCooldown.secondsLeft}
                onVerify={() => {
                  void verifyCode();
                }}
                onResend={resendCode}
                onBack={backToContact}
              />
            </div>
          ) : (
            <AuthSendCodeButton
              isPhone={isPhone}
              isLoading={isLoading}
              isDisabled={
                isLoading || (isPhone ? !phoneFlow.isValid : !emailIsValid)
              }
              onSubmit={() => {
                if (isPhone) {
                  requestPhoneCode(phoneFlow.requestCode);
                } else {
                  requestEmailCode();
                }
              }}
            />
          )
        ) : (
          <div className="flex flex-col items-center justify-center gap-4">
            <ButtonLink
              href={`${OPURLConfig('APP').ENV_URL}/login`}
              variant="default"
              className="flex w-full items-center justify-center"
            >
              {t('auth.backToHomeAction')}
            </ButtonLink>

            <SocialLinks iconClassName="size-5 stroke-none text-muted-foreground" />
          </div>
        )}

        {!isConnectionError && !isErrorState && (
          <div className="text-center text-xs text-muted-foreground sm:text-sm">
            {isSignup
              ? t('auth.codeDeliveryHint')
              : t.rich('auth.noAccountPrompt', {
                  waitlist: (chunks: React.ReactNode) => (
                    <WaitlistSignup
                      trigger={
                        <Button
                          variant="link"
                          size="inline"
                          className="whitespace-normal underline [font:inherit] hover:no-underline"
                        >
                          {chunks}
                        </Button>
                      }
                    />
                  ),
                })}
          </div>
        )}
      </section>
    </AuthPanelShell>
  );
};

export default LoginPanel;
