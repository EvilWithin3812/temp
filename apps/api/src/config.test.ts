import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const REQUIRED = {
  DATABASE_URL: 'postgres://owner@localhost/circle',
  IDENTITY_DATABASE_URL: 'postgres://circle_identity@localhost/circle',
  CONTENT_DATABASE_URL: 'postgres://circle_content@localhost/circle',
};

describe('config', () => {
  it('has defaults: port 3000, AUTH_MODE=off, the Vite origin, no Microsoft', () => {
    expect(loadConfig(REQUIRED)).toEqual({
      ...REQUIRED,
      NODE_ENV: 'development',
      PORT: 3000,
      PUBLIC_ORIGIN: 'http://localhost:5173',
      REDIS_URL: 'redis://localhost:6379',
      AUTH_MODE: 'off',
      MICROSOFT_CLIENT_ID: undefined,
      MICROSOFT_CLIENT_SECRET: undefined,
    });
  });

  it('reads the environment', () => {
    const c = loadConfig({
      ...REQUIRED,
      PORT: '4000',
      AUTH_MODE: 'dev',
      NODE_ENV: 'test',
      PUBLIC_ORIGIN: 'https://circle.example',
      MICROSOFT_CLIENT_ID: 'id',
      MICROSOFT_CLIENT_SECRET: 'secret',
    });
    expect(c).toMatchObject({ PORT: 4000, AUTH_MODE: 'dev', NODE_ENV: 'test', PUBLIC_ORIGIN: 'https://circle.example' });
    expect(c).toMatchObject({ MICROSOFT_CLIENT_ID: 'id', MICROSOFT_CLIENT_SECRET: 'secret' });
  });

  it('treats empty Microsoft values as not configured', () => {
    const c = loadConfig({ ...REQUIRED, MICROSOFT_CLIENT_ID: 'id', MICROSOFT_CLIENT_SECRET: '' });
    expect(c.MICROSOFT_CLIENT_SECRET).toBeUndefined();
  });

  it('refuses AUTH_MODE=dev in production', () => {
    expect(() => loadConfig({ ...REQUIRED, AUTH_MODE: 'dev', NODE_ENV: 'production' })).toThrow(/AUTH_MODE=dev/);
    expect(loadConfig({ ...REQUIRED, AUTH_MODE: 'off', NODE_ENV: 'production' }).AUTH_MODE).toBe('off');
  });

  it('rejects unknown auth modes', () => {
    expect(() => loadConfig({ ...REQUIRED, AUTH_MODE: 'yes' })).toThrow(/AUTH_MODE/);
  });

  it('lists the names of missing or bad settings, never their values', () => {
    let message = '';
    try {
      loadConfig({ IDENTITY_DATABASE_URL: 'postgres://secret-password@x/y', PUBLIC_ORIGIN: 'not a url' });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/DATABASE_URL/);
    expect(message).toMatch(/CONTENT_DATABASE_URL/);
    expect(message).toMatch(/PUBLIC_ORIGIN/);
    expect(message).not.toContain('secret-password');
    expect(message).not.toContain('not a url');
  });
});
