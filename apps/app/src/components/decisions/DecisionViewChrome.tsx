'use client';

import { useTrackPageView } from '@/hooks/useTrackPageView';
import { useUser } from '@/utils/UserProvider';
import { userCanInteract } from '@/utils/userCanInteract';
import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { SidebarProvider } from '@op/sense/Sidebar';
import { useSelectedLayoutSegment } from 'next/navigation';
import { type ReactNode, Suspense, createContext, use } from 'react';

import ErrorBoundary from '@/components/ErrorBoundary';
import { SidebarNav } from '@/components/SidebarNav';
import { SIDEBAR_NAV_STYLE } from '@/components/SidebarNav/sidebarNavStyle';
import { DecisionContentSkeleton } from '@/components/skeletons/DecisionSkeleton';

import { ProcessAdminOverviewSkeleton } from './ProcessAdmin/ProcessAdminOverviewSkeleton';
import { ProcessTopBar } from './ProcessAdmin/ProcessTopBar';
import { useProcessAdminDecision } from './ProcessAdmin/useProcessAdminDecision';
import { DecisionViewPinOffsetContext } from './decisionViewPinOffset';

interface DecisionViewChromeProps {
  slug: string;
  instanceId: string;
  /** Whether the viewer gets the process page and its top bar instead of `legacyHeader`. */
  hasProcessTopBar: boolean;
  legacyHeader: ReactNode;
  children: ReactNode;
}

/**
 * The header and scrolling content of the overview and proposals pages. For a
 * viewer with the process page, the overview brings its own frame and the
 * proposals page gets the process top bar, picked by the route segment under
 * the shared layout; everyone else keeps `legacyHeader` on both. Either way the
 * header stays put and the content below it is the scroll container the
 * proposals filter bar pins inside. The page view is tracked here, once per
 * visit, because the bar changes as the viewer moves between the two pages.
 */
export function DecisionViewChrome({
  slug,
  instanceId,
  hasProcessTopBar,
  legacyHeader,
  children,
}: DecisionViewChromeProps) {
  const segment = useSelectedLayoutSegment();

  useTrackPageView(
    'process_viewed',
    getDecisionCommonProperties({ decisionInstanceId: instanceId }),
    [instanceId],
  );

  const legacyFrame = (
    <div className="grid h-dvh grid-rows-[auto_1fr]">
      {legacyHeader}
      <div className="min-w-0 overflow-x-clip overflow-y-auto">{children}</div>
    </div>
  );

  if (!hasProcessTopBar) {
    return legacyFrame;
  }

  if (segment === 'current') {
    return (
      <ErrorBoundary fallback={legacyFrame}>
        <Suspense fallback={legacyFrame}>
          <ProposalsPageFrame slug={slug}>{children}</ProposalsPageFrame>
        </Suspense>
      </ErrorBoundary>
    );
  }

  return <ProcessPageContext value>{children}</ProcessPageContext>;
}

/** The overview's loading state, shaped like whichever page the viewer gets. */
export function DecisionOverviewLoading() {
  return use(ProcessPageContext) ? (
    <ProcessAdminOverviewSkeleton />
  ) : (
    <DecisionContentSkeleton />
  );
}

const ProcessPageContext = createContext(false);

function ProposalsPageFrame({
  slug,
  children,
}: {
  slug: string;
  children: ReactNode;
}) {
  const { user } = useUser();
  const [decisionProfile] = useProcessAdminDecision(slug);
  const instance = decisionProfile.processInstance;
  const hasAppMenu = userCanInteract(user);

  return (
    <SidebarProvider
      defaultOpen={false}
      style={SIDEBAR_NAV_STYLE}
      className="h-dvh flex-col bg-background [--header-height:--spacing(14)]"
    >
      <ProcessTopBar
        slug={slug}
        process={{ name: decisionProfile.name, instance }}
        hasAppMenu={hasAppMenu}
        backTo={{ href: `/decisions/${slug}`, label: decisionProfile.name }}
      />
      <div className="flex min-h-0 flex-1">
        {hasAppMenu ? <SidebarNav /> : null}
        <div className="min-w-0 flex-1 overflow-x-clip overflow-y-auto">
          <DecisionViewPinOffsetContext value={0}>
            {children}
          </DecisionViewPinOffsetContext>
        </div>
      </div>
    </SidebarProvider>
  );
}
