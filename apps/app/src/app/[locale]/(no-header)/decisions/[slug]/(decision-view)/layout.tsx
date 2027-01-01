import { canEngageWithProposals } from '@/utils/canEngageWithProposals';
import {
  HydrationBoundary,
  createServerUtils,
  dehydrate,
} from '@op/api/server';
import { type ReactNode, Suspense } from 'react';

import { DecisionHeader } from '@/components/decisions/DecisionHeader';
import { DecisionOverlays } from '@/components/decisions/DecisionOverlays';
import { DecisionViewChrome } from '@/components/decisions/DecisionViewChrome';
import { DecisionViewToggle } from '@/components/decisions/DecisionViewToggle';
import { ResumePendingEngagement } from '@/components/decisions/ResumePendingEngagement';
import { hasFirstPhaseStarted } from '@/components/decisions/hasFirstPhaseStarted';

import { getHasProcessPage } from './getHasProcessPage';
import { loadDecision } from './loadDecision';

/**
 * Shared shell for the overview and current-phase tabs. Living in a layout
 * means the header, the Overview / Current Phase toggle, and the updates side
 * panel persist across tab switches — the tab content is the only thing that
 * swaps, which is what makes the switch feel like a single page. The header and
 * toggle read everything they need from `loadDecision` (the single slug fetch,
 * enriched with `access` + encoded `instanceData`), so the layout makes no
 * separate `getInstance` call. The /current tab seeds its own `getInstance`
 * cache in its page.
 */
const DecisionViewLayout = async ({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string; locale: string }>;
}) => {
  const { slug } = await params;

  const [{ decisionProfile, instanceId }, hasProcessPage] = await Promise.all([
    loadDecision(slug),
    getHasProcessPage(),
  ]);
  const instance = decisionProfile.processInstance;

  // The process page and the proposals page's top bar read the process from
  // the query cache, so a rename in its Settings shows at once.
  const { utils, queryClient } = await createServerUtils();
  if (hasProcessPage) {
    queryClient.setQueryData(
      utils.decision.getDecisionBySlug.queryOptions({ slug }).queryKey,
      decisionProfile,
    );
  }

  // The process is "active" once its first phase begins — read from the phases
  // loadDecision already returned (no separate getInstance fetch).
  const isActive = hasFirstPhaseStarted(instance.instanceData.phases);
  const access = instance.access;

  return (
    <DecisionOverlays
      decisionProfileId={decisionProfile.id}
      processInstance={instance}
    >
      <HydrationBoundary state={dehydrate(queryClient)}>
        <DecisionViewChrome
          slug={slug}
          instanceId={instanceId}
          hasProcessPage={hasProcessPage}
          legacyHeader={
            <DecisionHeader
              instanceId={instanceId}
              decisionSlug={slug}
              isAdmin={access?.admin}
              canReadUpdates={access?.admin === true || access?.read === true}
              profileName={decisionProfile.name}
              // Pass the instance so the header renders from props (no client
              // getInstance query on this route).
              processInstance={instance}
              showStepper={false}
              // Hidden until the first phase begins.
              centerSlot={
                isActive ? (
                  <DecisionViewToggle decisionSlug={slug} />
                ) : undefined
              }
            />
          }
        >
          {children}
        </DecisionViewChrome>
      </HydrationBoundary>
      <Suspense fallback={null}>
        <ResumePendingEngagement
          canEngage={canEngageWithProposals(access)}
          processInstanceId={instanceId}
        />
      </Suspense>
    </DecisionOverlays>
  );
};

export default DecisionViewLayout;
