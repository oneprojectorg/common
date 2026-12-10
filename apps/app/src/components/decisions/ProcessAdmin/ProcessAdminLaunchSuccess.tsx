'use client';

import type { ProcessNoun } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { DialogDescription, DialogTitle } from '@op/sense/Dialog';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@op/sense/InputGroup';
import { toast } from '@op/sense/Toast';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { LuCheck, LuCopy, LuLink } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { getProcessUrl } from './getProcessUrl';

interface ProcessAdminLaunchSuccessProps {
  slug: string;
  isPrivate: boolean;
  expectedParticipants: number | null;
  expectedProposals: number | null;
  noun: ProcessNoun;
  onGoLive: () => void;
}

const COPIED_MS = 1600;

/** The launch dialog once the process is live: its link to share, and the way onto the live page. */
export function ProcessAdminLaunchSuccess({
  slug,
  isPrivate,
  expectedParticipants,
  expectedProposals,
  noun,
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
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-40 launch-glow"
      />
      <div aria-hidden className="relative">
        <span className="absolute inset-0 launch-ring rounded-full bg-primary" />
        <span className="relative flex size-14 launch-pop-in items-center justify-center rounded-full bg-primary text-primary-foreground">
          <LuCheck className="size-7" />
        </span>
      </div>
      <div className="relative flex flex-col gap-2">
        <DialogTitle
          ref={titleRef}
          tabIndex={-1}
          data-step="1"
          className="launch-rise-in outline-none"
        >
          {t('launchSuccessTitle')}
        </DialogTitle>
        <DialogDescription data-step="2" className="launch-rise-in">
          {t(
            isPrivate
              ? 'launchSuccessUnlistedDescription'
              : 'launchSuccessPublicDescription',
          )}
        </DialogDescription>
      </div>
      <InputGroup data-step="3" className="launch-rise-in bg-muted">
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
          {/* The live region announces the copy, so the name stays put. */}
          <InputGroupButton
            variant="outline"
            size="sm"
            aria-label={tShared('Copy')}
            onClick={copyLink}
          >
            {/* Both labels share one cell, so the swap is a crossfade and the button keeps its width. */}
            <span aria-hidden className="grid *:col-start-1 *:row-start-1">
              <CopyLabel isShown={!isCopied}>
                <LuCopy />
                {tShared('Copy')}
              </CopyLabel>
              <CopyLabel isShown={isCopied}>
                <LuCheck />
                {tShared('Copied')}
              </CopyLabel>
            </span>
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <span aria-live="polite" className="sr-only">
        {isCopied ? t('linkCopied') : ''}
      </span>
      {expectedParticipants === null && expectedProposals === null ? null : (
        <p
          data-step="4"
          className="launch-rise-in text-sm text-muted-foreground"
        >
          {t('launchSuccessBaseline', {
            shown: getShownTargets(expectedParticipants, expectedProposals),
            participants: expectedParticipants ?? 0,
            proposals: expectedProposals ?? 0,
            noun,
          })}
        </p>
      )}
      <Button
        data-step="5"
        className="w-full launch-rise-in"
        onClick={onGoLive}
      >
        {t('launchSuccessGoAction')}
      </Button>
    </div>
  );
}

function CopyLabel({
  isShown,
  children,
}: {
  isShown: boolean;
  children: ReactNode;
}) {
  return (
    <span
      data-shown={isShown || undefined}
      className="flex items-center justify-center gap-2 opacity-0 transition-opacity duration-150 ease-in data-shown:opacity-100 data-shown:ease-out"
    >
      {children}
    </span>
  );
}

function getShownTargets(
  expectedParticipants: number | null,
  expectedProposals: number | null,
) {
  if (expectedParticipants === null) {
    return 'proposals';
  }
  return expectedProposals === null ? 'participants' : 'both';
}
