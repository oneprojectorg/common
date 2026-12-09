import { type ComponentType, Suspense, use } from 'react';

const pending: Promise<unknown>[] = [];
let held: Promise<void> | null = null;

/**
 * Stands in for `next/dynamic` in unit tests:
 * `vi.mock('next/dynamic', () => import('@/testing/nextDynamic'))`, then
 * `beforeAll(dynamicImportsSettled)`, so every lazy component has loaded
 * before a test looks for it.
 */
export default function dynamic<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
  options?: { loading?: () => null },
) {
  let Loaded: ComponentType<Props> | null = null;
  const loading = load().then((component) => {
    Loaded = component;
  });
  pending.push(loading);

  function Lazy(props: Props) {
    if (held) {
      use(held);
    }
    if (!Loaded) {
      use(loading);
    }
    return Loaded ? <Loaded {...props} /> : null;
  }

  if (!options?.loading) {
    return Lazy;
  }
  const Loading = options.loading;
  return function Dynamic(props: Props) {
    return (
      <Suspense fallback={<Loading />}>
        <Lazy {...props} />
      </Suspense>
    );
  };
}

export async function dynamicImportsSettled() {
  let settled = 0;
  while (settled !== pending.length) {
    settled = pending.length;
    await Promise.all(pending);
  }
}

/**
 * Makes every lazy component suspend, as one does while its chunk downloads,
 * until the returned function releases them.
 */
export function holdDynamicImports() {
  let release = () => {};
  held = new Promise((resolve) => {
    release = () => {
      held = null;
      resolve();
    };
  });
  return release;
}
