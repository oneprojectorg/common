import { coverageConfig } from '@op/vitest-config/coverage';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: coverageConfig(),
    environment: 'node',
    include: ['src/**/*.unit.test.ts'],
  },
});
