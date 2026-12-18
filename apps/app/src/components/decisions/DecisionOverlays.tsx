import type { ProcessInstance } from '@op/api/encoders';
import { type ReactNode, Suspense } from 'react';

import { DecisionSidePanel } from './DecisionSidePanel';
import { DecisionTranslationProvider } from './DecisionTranslationContext';
import { JoinAccountModal } from './JoinAccountModal';
import { JoinFlowProvider } from './JoinFlowContext';
import { PhaseEntryCustomForm } from './PhaseEntryCustomForm';
import { PromoteAccountModal } from './PromoteAccountModal';
import { getDecisionDetectionText } from './translationDetectionText';

/**
 * The translation context plus the panels and dialogs a decision page opens
 * from its URL (`?panel=`, `?promote=`, `?resultsLive=`, `?join=`). Each reads
 * its param through nuqs, so each sits in its own Suspense: a page that Next
 * prerenders as a static shell would otherwise read search params outside a
 * request and throw. All are closed by default, hence the null fallbacks.
 */
export const DecisionOverlays = ({
  decisionProfileId,
  processInstance,
  children,
}: {
  decisionProfileId: string;
  processInstance: ProcessInstance;
  children: ReactNode;
}) => {
  const access = processInstance.access;
  // A viewer who can submit proposals without an account is on a public
  // process, where Join (account claim) replaces Log in.
  const canJoin = access?.submitProposals === true;

  return (
    <DecisionTranslationProvider
      decisionProfileId={processInstance.profileId}
      detectionText={getDecisionDetectionText(processInstance)}
    >
      <JoinFlowProvider available={canJoin}>{children}</JoinFlowProvider>
      <Suspense fallback={null}>
        <DecisionSidePanel
          decisionProfileId={decisionProfileId}
          instanceId={processInstance.id}
          access={access}
        />
      </Suspense>
      {/* Opened by the `?promote=1` redirect the proposal editor issues after an anonymous submit. */}
      <Suspense fallback={null}>
        <PromoteAccountModal />
      </Suspense>
      <Suspense fallback={null}>
        <PhaseEntryCustomForm instanceId={processInstance.id} />
      </Suspense>
      {canJoin ? (
        <Suspense fallback={null}>
          <JoinAccountModal processInstanceId={processInstance.id} />
        </Suspense>
      ) : null}
    </DecisionTranslationProvider>
  );
};
