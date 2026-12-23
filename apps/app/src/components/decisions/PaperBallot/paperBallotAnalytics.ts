'use client';

import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useRef } from 'react';

import type { ExternalBallotScanStatus } from './externalBallotScanCopy';
import type { ExternalBallotUploadMode } from './externalBallotUploadFiles';

/**
 * Sends `paper_ballot_add_dialog_opened` each time the single photo or the
 * bulk upload dialog opens. The server sees the upload, not the dialog.
 */
export const useTrackAddDialogOpened = ({
  processInstanceId,
  mode,
  isOpen,
}: {
  processInstanceId: string;
  mode: ExternalBallotUploadMode;
  isOpen: boolean;
}) => {
  const posthog = usePostHog();

  useEffect(() => {
    if (isOpen) {
      posthog.capture(
        'paper_ballot_add_dialog_opened',
        getDecisionCommonProperties({
          decisionInstanceId: processInstanceId,
          additionalProps: { mode },
        }),
      );
    }
  }, [posthog, processInstanceId, mode, isOpen]);
};

/**
 * Sends `paper_ballot_review_opened` once per scan, when its reading first
 * shows. Pass null while no read scan is on screen.
 */
export const useTrackReviewOpened = ({
  processInstanceId,
  scan,
}: {
  processInstanceId: string;
  scan: { id: string; status: ExternalBallotScanStatus } | null;
}) => {
  const posthog = usePostHog();
  const trackedScanIdRef = useRef<string | null>(null);
  const scanId = scan?.id ?? null;
  const status = scan?.status ?? null;

  useEffect(() => {
    if (
      scanId === null ||
      status === null ||
      trackedScanIdRef.current === scanId
    ) {
      return;
    }

    trackedScanIdRef.current = scanId;
    posthog.capture(
      'paper_ballot_review_opened',
      getDecisionCommonProperties({
        decisionInstanceId: processInstanceId,
        additionalProps: { scan_id: scanId, status },
      }),
    );
  }, [posthog, processInstanceId, scanId, status]);
};
