'use client';

import dynamic from 'next/dynamic';
import { type ReactNode, Suspense, useState } from 'react';

import { useDecisionTranslation } from '../DecisionTranslationContext';
import { ProposalHtmlContent } from '../ProposalHtmlContent';
import { type AboutBody, ReadOnlyAbout } from './ProcessAdminAboutView';
import { hasViewableOverviewBody } from './hasViewableOverviewBody';
import type { ProcessAdminStatus } from './processAdminStatus';

const DraftAbout = dynamic(() =>
  import('./ProcessAdminAbout').then((module) => module.DraftAbout),
);
const LiveAbout = dynamic(() =>
  import('./ProcessAdminAbout').then((module) => module.LiveAbout),
);

interface ProcessAdminAboutSectionProps {
  slug: string;
  instanceId: string;
  status: ProcessAdminStatus;
  /** The stored body, TipTap JSON or legacy HTML. */
  body?: AboutBody;
  description: string | null | undefined;
  /** The About body, server-rendered by the page so it ships as HTML. */
  aboutSlot: ReactNode;
  /** Edits the body; without it, an empty About is left out. */
  canManage: boolean;
}

/** The About column: an editor for an admin, the text alone for anyone else. */
export function ProcessAdminAboutSection({
  slug,
  instanceId,
  status,
  body,
  description,
  aboutSlot,
  canManage,
}: ProcessAdminAboutSectionProps) {
  // The server-rendered slot shows the body the page loaded with, so it is stale once that body changes.
  const [loadedBody] = useState(body);
  const isSlotCurrent = body === loadedBody;
  const storedBody = hasViewableOverviewBody(body) ? body : undefined;
  const shownSlot = isSlotCurrent ? aboutSlot : null;
  const translation = useDecisionTranslation();

  if (!canManage) {
    const translatedBody = translation?.overviewBody ? (
      <ProposalHtmlContent html={translation.overviewBody} />
    ) : null;
    const readSlot = translatedBody ?? shownSlot;
    const readDescription = translation?.description ?? description;
    return readSlot || storedBody || readDescription ? (
      <ReadOnlyAbout
        body={storedBody}
        description={readDescription}
        aboutSlot={readSlot}
      />
    ) : null;
  }

  const readOnly = (
    <ReadOnlyAbout
      body={storedBody}
      description={description}
      aboutSlot={shownSlot}
    />
  );
  if (status !== 'draft' && status !== 'live') {
    return readOnly;
  }
  return (
    <Suspense fallback={readOnly}>
      {status === 'draft' ? (
        <DraftAbout
          slug={slug}
          instanceId={instanceId}
          body={storedBody}
          description={description}
        />
      ) : (
        <LiveAbout
          slug={slug}
          instanceId={instanceId}
          body={storedBody}
          description={description}
          aboutSlot={shownSlot}
        />
      )}
    </Suspense>
  );
}
