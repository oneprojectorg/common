import { invalidate, invalidateMultiple } from '@op/cache';
import { db } from '@op/db/client';

import { getPhases } from './instancePhases';

/**
 * Cache-key suffixes for everything we cache under `type: 'decision'` keyed by
 * INSTANCE id. Centralized so writers don't drift from readers: if a getter
 * adds a new suffix, add it here and every mutation that already calls
 * `invalidateDecisionInstance` will drop it. The slug-keyed overview snapshot
 * (`getDecisionBySlug`, `[slug, 'slugProfile']`) is handled separately below
 * because its key is the profile slug, not the instance id.
 */
const DECISION_CACHE_KEYS = [
  'instance:v2',
  // Versioned because the cached payload now carries the phase forms.
  'categories:v2',
  // Versioned because the cached payload shape changed in ADR-0003; old
  // entries expire on their own.
  'submitters:v2',
  // Versioned because the total became an amount with its currency.
  'stats:v2',
] as const;

/**
 * Invalidate every cached projection of a decision instance — the instance
 * snapshot (`getInstance`), the categories list (`getProcessCategories`), the
 * participation face-pile of every phase (`listProposalSubmitters`), the
 * results stats (`getResultsStats`), and the slug-keyed overview snapshot
 * (`getDecisionBySlug`). Call from any mutation that touches
 * `processInstances`, `decisionProcesses`, the linked profile, or any of this
 * instance's proposals.
 */
export const invalidateDecisionInstance = async (instanceId: string) => {
  // Resolve the slug here so every existing caller gets the slug-keyed
  // invalidation without a signature change. If the instance is already gone
  // (post-delete), the slug can't be resolved and the snapshot's 5-minute TTL
  // bounds the stale window — the per-request access check keeps a deleted
  // decision unreadable regardless.
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    with: { profile: { columns: { slug: true } } },
  });
  const slug = instance?.profile?.slug;
  const phases = instance ? await getPhases({ instance }) : [];

  await Promise.all([
    invalidateMultiple({
      type: 'decision',
      paramsList: [
        ...DECISION_CACHE_KEYS.map((suffix) => [instanceId, suffix]),
        ...getPhaseSubmittersCacheParams({ instanceId, phases }),
      ],
    }),
    slug
      ? invalidate({ type: 'decision', params: [slug, 'slugProfile'] })
      : Promise.resolve(),
  ]);
};

/**
 * Invalidate only the participation face-pile of every phase, for a change
 * that shows there and nowhere else in the decision, such as a submitter's
 * name or avatar.
 */
export const invalidateProposalSubmitters = async (instanceId: string) => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
  });
  const phases = instance ? await getPhases({ instance }) : [];

  await invalidateMultiple({
    type: 'decision',
    paramsList: [
      getProposalSubmittersCacheParams({ processInstanceId: instanceId }),
      ...getPhaseSubmittersCacheParams({ instanceId, phases }),
    ],
  });
};

const getPhaseSubmittersCacheParams = ({
  instanceId,
  phases,
}: {
  instanceId: string;
  phases: { phaseId: string }[];
}) =>
  phases.map((phase) =>
    getProposalSubmittersCacheParams({
      processInstanceId: instanceId,
      phaseId: phase.phaseId,
    }),
  );

/** The current phase keeps the key it had before phases were requestable. */
export const getProposalSubmittersCacheParams = ({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId?: string;
}): string[] =>
  // Versioned because the cached payload shape changed in ADR-0003; old
  // entries expire on their own.
  phaseId
    ? [processInstanceId, 'submitters:v2', phaseId]
    : [processInstanceId, 'submitters:v2'];
