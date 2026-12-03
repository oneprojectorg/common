'use client';

import { trpc } from '@op/api/client';

export function useProcessAdminDecision(slug: string) {
  // Server-seeded data registers no realtime channels until a client fetch.
  return trpc.decision.getDecisionBySlug.useSuspenseQuery(
    { slug },
    { refetchOnMount: 'always' },
  );
}
