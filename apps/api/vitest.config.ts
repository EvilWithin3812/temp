import { defineConfig } from 'vitest/config';

// Tests share one real Postgres database and one Redis db, so files run one at a time.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
