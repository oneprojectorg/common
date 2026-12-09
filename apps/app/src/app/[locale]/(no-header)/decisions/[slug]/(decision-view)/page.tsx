import {
  HydrationBoundary,
  createServerUtils,
  dehydrate,
} from '@op/api/server';
import { OPURLConfig, getTextPreview } from '@op/core';
import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { DecisionOverview } from '@/components/decisions/DecisionOverview';
import { ProcessAdminOverview } from '@/components/decisions/ProcessAdmin/ProcessAdminOverview';
import { hasViewableOverviewBody } from '@/components/decisions/ProcessAdmin/hasViewableOverviewBody';
import { isProcessOpen } from '@/components/decisions/ProcessAdmin/processAdminStatus';
import { RichTextRenderer } from '@/components/decisions/RichTextRenderer';
import { hasFirstPhaseStarted } from '@/components/decisions/hasFirstPhaseStarted';

import { getHasProcessPage } from './getHasProcessPage';
import { loadDecision } from './loadDecision';

type ProcessInstance = Awaited<
  ReturnType<typeof loadDecision>
>['decisionProfile']['processInstance'];

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; locale: string }>;
}): Promise<Metadata> {
  const { slug, locale } = await params;

  try {
    const [{ decisionProfile }, t] = await Promise.all([
      loadDecision(slug),
      getTranslations({ locale }),
    ]);
    const name = decisionProfile.name || t('decisions.decisionLabel');
    const steward = decisionProfile.processInstance?.steward?.name;
    const description =
      getTextPreview({
        content: decisionProfile.bio ?? decisionProfile.mission ?? '',
        maxLines: 3,
        maxLength: 155,
      }) || undefined;

    // robots is set only here, in the publicly-readable path, and only in
    // production — staging/preview keep the global noindex from the root
    // layout, as does a private decision (loadDecision throws into the catch
    // below). The colocated opengraph-image route supplies og:image for this
    // page; /current re-exports it for its own segment.
    return {
      title: steward ? `${name} | ${steward}` : name,
      description,
      ...(OPURLConfig('APP').IS_PRODUCTION
        ? { robots: { index: true, follow: true } }
        : {}),
      openGraph: {
        title: name,
        description,
        type: 'article',
      },
      twitter: {
        card: 'summary_large_image',
        title: name,
        description,
      },
    };
  } catch {
    return {};
  }
}

/**
 * The decision's page at /decisions/[slug]. A signed-in viewer with
 * `new_process_admin_enabled` gets the process page, which brings its own top
 * bar; everyone else gets the old overview under the layout's header and the
 * Overview / Current Phase toggle.
 *
 * Single fetch: everything either page renders (body, phases, headline,
 * access) comes from `loadDecision` (getDecisionBySlug, which the router
 * enriches with `access` + encoded `instanceData`). No separate `getInstance`
 * call — the content + per-user access ride on the one slug fetch the route
 * already makes. The old overview reads it via props; the process page reads
 * it from the query cache the layout seeds.
 */
const DecisionOverviewPage = async ({
  params,
}: {
  params: Promise<{ slug: string }>;
}) => {
  const { slug } = await params;
  const [{ decisionProfile, instanceId }, hasProcessPage] = await Promise.all([
    loadDecision(slug),
    getHasProcessPage(),
  ]);
  const instance = decisionProfile.processInstance;

  if (hasProcessPage) {
    return <ProcessPage slug={slug} instance={instance} />;
  }

  // The "About" body ships as server HTML (no client JS) from the overview's
  // rich-text content. Null when there's no body (falls back to the plain
  // description in OverviewAbout).
  const body = instance.instanceData?.overview?.body;
  const aboutSlot = body ? <RichTextRenderer content={body} /> : null;

  // The process is "active" once its first phase begins; the proposal CTAs stay
  // hidden until then. Same gate as the view toggle in the layout.
  const isActive = hasFirstPhaseStarted(instance.instanceData?.phases);

  return (
    <DecisionOverview
      instanceId={instanceId}
      decisionSlug={slug}
      processInstance={instance}
      aboutSlot={aboutSlot}
      isActive={isActive}
    />
  );
};

export default DecisionOverviewPage;

async function ProcessPage({
  slug,
  instance,
}: {
  slug: string;
  instance: ProcessInstance;
}) {
  const { utils, queryClient } = await createServerUtils();
  if (instance.profileId) {
    await utils.resources.list.prefetch({ profileId: instance.profileId });
  }
  const isOpen = isProcessOpen({
    status: instance.status,
    phases: instance.instanceData.phases,
  });

  // Same server render as the old overview, so admins and participants see one
  // renderer and the body is in the HTML instead of appearing after hydration.
  const body = instance.instanceData.overview?.body;
  const aboutSlot = hasViewableOverviewBody(body) ? (
    <RichTextRenderer content={body} />
  ) : null;

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ProcessAdminOverview slug={slug} isOpen={isOpen} aboutSlot={aboutSlot} />
    </HydrationBoundary>
  );
}
