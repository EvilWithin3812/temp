import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Synthesising CDK stacks is slow on a cold start.
  test: { testTimeout: 60_000 },
});
