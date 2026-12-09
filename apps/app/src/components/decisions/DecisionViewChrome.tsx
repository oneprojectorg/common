'use client';

import { useTrackPageView } from '@/hooks/useTrackPageView';
import { useUser } from '@/utils/UserProvider';
import { userCanInteract } from '@/utils/userCanInteract';
import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { SidebarProvider } from '@op/sense/Sidebar';
import { useSelectedLayoutSegment } from 'next/navigation';
import { type ReactNode, Suspense } from 'react';

import ErrorBoundary from '@/components/ErrorBoundary';
import { SidebarNav } from '@/components/SidebarNav';
import { SIDEBAR_NAV_STYLE } from '@/components/SidebarNav/sidebarNavStyle';

import { ProcessTopBar } from './ProcessAdmin/ProcessTopBar';
import { useProcessAdminDecision } from './ProcessAdmin/useProcessAdminDecision';
import { DecisionViewPinOffsetContext } from './decisionViewPinOffset';

interface DecisionViewChromeProps {
  slug: string;
  instanceId: string;
  /** Whether the proposals page gets the process page's top bar instead of `legacyHeader`. */
  hasProcessTopBar: boolean;
  legacyHeader: ReactNode;
  children: ReactNode;
}

/**
 * The header and scrolling content of the overview and proposals pages. The
 * proposals page moves to the process page's top bar ahead of the overview,
 * so the bar is picked by the route segment under the shared layout. Either
 * way the header stays put and the content below it is the scroll container
 * the proposals filter bar pins inside. The page view is tracked here, once per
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

  if (hasProcessTopBar && segment === 'current') {
    return (
      <ErrorBoundary fallback={legacyFrame}>
        <Suspense fallback={legacyFrame}>
          <ProposalsPageFrame slug={slug}>{children}</ProposalsPageFrame>
        </Suspense>
      </ErrorBoundary>
    );
  }

  return legacyFrame;
}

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
        backTo={{
          // Until the process page replaces the overview, only admins can open it.
          href:
            instance.access?.admin === true
              ? `/decisions/${slug}/manage`
              : `/decisions/${slug}`,
          label: decisionProfile.name,
        }}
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
