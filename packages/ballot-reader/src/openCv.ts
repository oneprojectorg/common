import type { CV, Mat } from '@techstark/opencv-js';

export type { CV, Mat };

/** A WASM object that must be freed: a `Mat` or a `MatVector`. */
interface Deletable {
  delete(): unknown;
  isDeleted(): boolean;
}

let loading: Promise<{ cv: CV }> | undefined;

/**
 * Loads the OpenCV WASM build on first use; later calls share the one
 * instance. Importing the package costs nothing until a read runs.
 *
 * Resolves to a wrapper: the Emscripten module can be a thenable, and a
 * promise that resolved to it directly would try to adopt it.
 */
export const loadOpenCv = (): Promise<{ cv: CV }> => {
  loading ??= import('@techstark/opencv-js').then(async (imported) => ({
    cv: await whenReady(getDefault(imported)),
  }));

  return loading;
};

/**
 * Tracks the matrices of one read so that each is freed exactly once: WASM
 * memory is not garbage collected.
 */
export class MatScope {
  private readonly mats: Deletable[] = [];

  track<T extends Deletable>(mat: T): T {
    this.mats.push(mat);

    return mat;
  }

  deleteAll(): void {
    for (const mat of this.mats.splice(0)) {
      if (!mat.isDeleted()) {
        mat.delete();
      }
    }
  }
}

/** Runs `fn` with a fresh scope and frees every matrix it tracked. */
export const withMatScope = <T>(fn: (scope: MatScope) => T): T => {
  const scope = new MatScope();

  try {
    return fn(scope);
  } finally {
    scope.deleteAll();
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  (typeof value === 'object' || typeof value === 'function') && value !== null;

const isOpenCv = (value: unknown): value is CV =>
  isRecord(value) && typeof value.Mat === 'function';

const getDefault = (imported: unknown): unknown =>
  isRecord(imported) && 'default' in imported ? imported.default : imported;

const whenReady = async (value: unknown): Promise<CV> => {
  const resolved: unknown = value instanceof Promise ? await value : value;

  if (isOpenCv(resolved)) {
    return resolved;
  }

  if (!isRecord(resolved)) {
    throw new Error('OpenCV did not load');
  }

  await new Promise<void>((resolve) => {
    Object.assign(resolved, { onRuntimeInitialized: () => resolve() });
  });

  if (!isOpenCv(resolved)) {
    throw new Error('OpenCV did not initialise');
  }

  return resolved;
};
