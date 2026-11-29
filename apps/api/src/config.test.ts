import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

describe('config', () => {
  it('defaults to port 3000 and AUTH_MODE=off', () => {
    expect(loadConfig({})).toEqual({ port: 3000, databaseUrl: undefined, authMode: 'off', nodeEnv: 'development' });
  });

  it('reads the environment', () => {
    const c = loadConfig({ PORT: '4000', AUTH_MODE: 'dev', DATABASE_URL: 'postgres://x', NODE_ENV: 'test' });
    expect(c).toEqual({ port: 4000, databaseUrl: 'postgres://x', authMode: 'dev', nodeEnv: 'test' });
  });

  it('refuses AUTH_MODE=dev in production', () => {
    expect(() => loadConfig({ AUTH_MODE: 'dev', NODE_ENV: 'production' })).toThrow(/AUTH_MODE=dev/);
    expect(loadConfig({ AUTH_MODE: 'off', NODE_ENV: 'production' }).authMode).toBe('off');
  });

  it('rejects unknown auth modes', () => {
    expect(() => loadConfig({ AUTH_MODE: 'yes' })).toThrow(/AUTH_MODE/);
  });
});
