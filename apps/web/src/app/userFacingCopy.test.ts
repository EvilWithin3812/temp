import { describe, expect, it } from 'vitest';

/**
 * Students are never told that staff or faculty can join. Scans the source of every screen,
 * feature, UI part and app shell (not tests, not the private admin page, not code comments).
 */
const sources = import.meta.glob<string>(
  [
    '../{screens,features,ui,app}/**/*.{ts,tsx}',
    '!../**/*.test.{ts,tsx}',
    '!../features/admin/**',
    '!../screens/AdminScreen.tsx',
    '!../app/AdminRoute.tsx',
  ],
  { query: '?raw', import: 'default', eager: true },
);

/** Drops block comments (including JSX `{/* … *\/}`) and line comments, keeping `://` in URLs. */
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('user-facing copy', () => {
  it('scans the screens', () => {
    expect(Object.keys(sources)).toContain('../screens/YouScreen.tsx');
    expect(Object.keys(sources)).toContain('../features/auth/WelcomeStep.tsx');
    expect(Object.keys(sources).some((f) => f.includes('admin') || f.includes('.test.'))).toBe(false);
  });

  it('never mentions faculty, or that staff can join', () => {
    const hits = Object.entries(sources).flatMap(([file, code]) =>
      withoutComments(code)
        .split('\n')
        .filter((line) => /faculty|staff can|staff and|staff or|Bennett staff/i.test(line))
        .map((line) => `${file}: ${line.trim()}`),
    );
    expect(hits).toEqual([]);
  });
});
