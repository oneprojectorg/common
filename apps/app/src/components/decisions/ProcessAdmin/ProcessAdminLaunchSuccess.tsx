'use client';

import { Button } from '@op/sense/Button';
import { DialogDescription, DialogTitle } from '@op/sense/Dialog';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@op/sense/InputGroup';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { useEffect, useRef, useState } from 'react';
import { LuCheck, LuCopy, LuLink } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { getProcessUrl } from './getProcessUrl';

import styles from './launchSuccess.module.css';

interface ProcessAdminLaunchSuccessProps {
  slug: string;
  isPrivate: boolean;
  isLeaving: boolean;
  onGoLive: () => void;
}

const COPIED_MS = 1600;

/** The launch dialog once the process is live: its link to share, and the way onto the live page. */
export function ProcessAdminLaunchSuccess({
  slug,
  isPrivate,
  isLeaving,
  onGoLive,
}: ProcessAdminLaunchSuccessProps) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [isCopied, setIsCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const processUrl = getProcessUrl(slug);

  // The Launch button that held focus is gone; the title says what happened.
  useEffect(() => {
    titleRef.current?.focus();
    return () => clearTimeout(copiedTimer.current);
  }, []);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(processUrl);
    } catch {
      toast.error(t('linkCopyFailed'));
      return;
    }
    setIsCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setIsCopied(false), COPIED_MS);
  };

  return (
    <div className="relative flex flex-col items-center gap-6 overflow-hidden px-6 pt-10 pb-6 text-center">
      <div aria-hidden className={styles.glow} />
      <div aria-hidden className="relative">
        <span
          className={cn(
            'absolute inset-0 rounded-full bg-primary',
            styles.ring,
          )}
        />
        <span
          className={cn(
            'relative flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground',
            styles.icon,
          )}
        >
          <LuCheck className="size-7" />
        </span>
      </div>
      <div className="relative flex flex-col gap-2">
        <DialogTitle
          ref={titleRef}
          tabIndex={-1}
          data-step="1"
          className={cn('outline-none', styles.rise)}
        >
          {t('launchSuccessTitle')}
        </DialogTitle>
        <DialogDescription data-step="2" className={styles.rise}>
          {t(
            isPrivate
              ? 'launchSuccessUnlistedDescription'
              : 'launchSuccessPublicDescription',
          )}
        </DialogDescription>
      </div>
      <InputGroup data-step="3" className={cn('bg-muted', styles.rise)}>
        <InputGroupAddon>
          <LuLink aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          readOnly
          dir="ltr"
          value={processUrl}
          aria-label={t('processLinkLabel')}
          onFocus={(event) => event.currentTarget.select()}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton variant="outline" size="sm" onClick={copyLink}>
            {isCopied ? <LuCheck aria-hidden /> : <LuCopy aria-hidden />}
            {isCopied ? tShared('Copied') : tShared('Copy')}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <span aria-live="polite" className="sr-only">
        {isCopied ? t('linkCopied') : ''}
      </span>
      <Button
        data-step="4"
        className={cn('w-full', styles.rise)}
        loading={isLeaving}
        onClick={onGoLive}
      >
        {t('launchSuccessGoAction')}
      </Button>
    </div>
  );
}
