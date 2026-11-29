import { defineConfig } from 'vitest/config';

// Two kinds of tests:
//   src/**/*.test.ts   unit tests next to the code, on in-memory repositories
//   test/**/*.test.ts  integration tests on real Postgres (circle_test) and Redis (db 1)
// The integration tests share one database and one Redis db, so files run one at a time.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['./test/globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
