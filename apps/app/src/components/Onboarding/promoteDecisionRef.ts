import { z } from 'zod';

export type PromoteDecisionRef = { kind: 'slug' | 'instanceId'; value: string };

const instanceIdSchema = z.uuid();

export const getPromoteDecisionRef = (
  searchParams: URLSearchParams,
  redirectPath: string,
): PromoteDecisionRef | null => {
  const explicit = searchParams.get('decision');
  if (explicit && instanceIdSchema.safeParse(explicit).success) {
    return { kind: 'instanceId', value: explicit };
  }

  const legacyId = redirectPath.match(
    /\/profile\/[^/?#]+\/decisions\/([^/?#]+)/,
  )?.[1];
  if (legacyId) {
    return { kind: 'instanceId', value: legacyId };
  }

  const slug = redirectPath.match(/\/decisions\/([^/?#]+)/)?.[1];
  return slug ? { kind: 'slug', value: slug } : null;
};
