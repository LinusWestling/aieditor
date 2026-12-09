import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// One test runner for the whole workspace. Daemon tests run in Node; UI tests
// (added by workstreams) can opt into jsdom per file with `// @vitest-environment jsdom`.
export default defineConfig({
  resolve: {
    alias: {
      '@aieditor/shared/version': fileURLToPath(new URL('./packages/shared/src/version.ts', import.meta.url)),
      '@aieditor/shared': fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'packages/*/test/**/*.test.ts',
      'apps/*/src/**/*.test.ts',
      'scripts/**/*.test.ts',
    ],
    environment: 'node',
    testTimeout: 20_000,
  },
});
