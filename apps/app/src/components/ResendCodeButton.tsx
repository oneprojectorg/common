'use client';

import { Button } from '@op/sense/Button';
import { type ComponentProps, useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

type ResendCodeButtonProps = Omit<
  ComponentProps<typeof Button>,
  'children' | 'aria-label' | 'aria-describedby'
> & {
  label: string;
  secondsLeft: number;
};

/**
 * "Resend code", held off while `secondsLeft` counts down. The button keeps
 * its name and its focus while it waits, and says once when it is ready.
 */
export const ResendCodeButton = ({
  label,
  secondsLeft,
  disabled,
  ...props
}: ResendCodeButtonProps) => {
  const t = useTranslations('auth');
  const hintId = useId();
  const isWaiting = secondsLeft > 0;

  const [hasWaited, setHasWaited] = useState(false);
  if (isWaiting && !hasWaited) {
    setHasWaited(true);
  }

  return (
    <>
      <Button
        {...props}
        aria-label={label}
        aria-describedby={isWaiting ? hintId : undefined}
        disabled={disabled || isWaiting}
        focusableWhenDisabled={isWaiting}
      >
        {isWaiting ? (
          <span aria-hidden>
            {t.rich('resendCodeIn', {
              time: formatCountdown(secondsLeft),
              countdown: (chunks) => (
                <bdi className="tabular-nums">{chunks}</bdi>
              ),
            })}
          </span>
        ) : (
          label
        )}
      </Button>
      <span id={hintId} hidden>
        {t('resendCodeWaitHint')}
      </span>
      <span role="status" className="sr-only">
        {hasWaited && !isWaiting ? t('resendCodeReady') : ''}
      </span>
    </>
  );
};

const formatCountdown = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
