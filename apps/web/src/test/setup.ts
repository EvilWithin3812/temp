import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';

// Tests run on the full mock whatever a developer's .env.local says (e.g. VITE_API_URL=/api).
// A test that needs the live API stubs it itself (see SignInScreen.test.tsx).
beforeEach(() => {
  vi.stubEnv('VITE_API_URL', '');
  vi.stubEnv('VITE_USE_MOCKS', '');
});

afterEach(() => {
  cleanup();
  // A link remembered for after sign-in (features/session/returnTo.ts) must not leak into the next test.
  sessionStorage.removeItem('circle.returnTo');
});
