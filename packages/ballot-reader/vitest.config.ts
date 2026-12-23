import { coverageConfig } from '@op/vitest-config/coverage';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: coverageConfig(),
    environment: 'node',
    include: ['src/**/*.unit.test.ts', 'test/**/*.unit.test.ts'],
    // Loading OpenCV's WASM takes about a second.
    testTimeout: 30_000,
    // OpenCV's CommonJS export is a promise. Vitest's default interop wraps it
    // in a module object that looks like a promise and breaks `import()`.
    deps: { interopDefault: false },
  },
});
