import type { ComponentType } from 'react';

const pending: Promise<unknown>[] = [];

/**
 * Stands in for `next/dynamic` in unit tests:
 * `vi.mock('next/dynamic', () => import('@/testing/nextDynamic'))`, then
 * `beforeAll(dynamicImportsSettled)`, so every lazy component has loaded
 * before a test looks for it.
 */
export default function dynamic<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
) {
  let Loaded: ComponentType<Props> | null = null;
  pending.push(
    load().then((component) => {
      Loaded = component;
    }),
  );

  return function Dynamic(props: Props) {
    return Loaded ? <Loaded {...props} /> : null;
  };
}

export async function dynamicImportsSettled() {
  let settled = 0;
  while (settled !== pending.length) {
    settled = pending.length;
    await Promise.all(pending);
  }
}
