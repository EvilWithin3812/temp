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
      AUTH_MODE: 'off',
      DB_POOL_MAX: 10,
      ORIGIN_VERIFY_SECRET: undefined,
      MICROSOFT_CLIENT_ID: undefined,
      MICROSOFT_CLIENT_SECRET: undefined,
      MEDIA_BUCKET: undefined,
      MEDIA_DIR: undefined,
      ADMIN_ACCOUNT_IDS: [],
      STATS_FUNCTION_NAME: undefined,
      STATS_DISTRIBUTION_ID: undefined,
      STATS_ALARM_PREFIX: undefined,
    });
  });

  it('reads the admin list: comma-separated account ids, empty means nobody', () => {
    const a = '0b9f6a5e-3c1d-4e2f-8a7b-1c2d3e4f5a6b';
    const b = '1c0a7b6f-4d2e-4f3a-9b8c-2d3e4f5a6b7c';
    expect(loadConfig({ ...REQUIRED, ADMIN_ACCOUNT_IDS: ` ${a}, ${b} ,` }).ADMIN_ACCOUNT_IDS).toEqual([a, b]);
    expect(loadConfig({ ...REQUIRED, ADMIN_ACCOUNT_IDS: '' }).ADMIN_ACCOUNT_IDS).toEqual([]);
  });

  it('refuses an admin list with something that is not an account id, without echoing it', () => {
    expect(() => loadConfig({ ...REQUIRED, ADMIN_ACCOUNT_IDS: 'E23CSEU2281' })).toThrow(/ADMIN_ACCOUNT_IDS/);
    expect(() => loadConfig({ ...REQUIRED, ADMIN_ACCOUNT_IDS: 'E23CSEU2281' })).not.toThrow(/E23CSEU2281/);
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

  const PROD = {
    ...REQUIRED,
    NODE_ENV: 'production',
    PUBLIC_ORIGIN: 'https://circle.example',
    ORIGIN_VERIFY_SECRET: 's',
    MEDIA_BUCKET: 'circle-media',
  };

  it('refuses AUTH_MODE=dev in production', () => {
    expect(() => loadConfig({ ...PROD, AUTH_MODE: 'dev' })).toThrow(/AUTH_MODE=dev/);
    expect(loadConfig({ ...PROD, AUTH_MODE: 'off' }).AUTH_MODE).toBe('off');
  });

  it('in production, needs the CloudFront secret and an https origin, but not the owner database URL', () => {
    const { DATABASE_URL: _owner, ...appOnly } = PROD;
    expect(loadConfig(appOnly).DATABASE_URL).toBeUndefined();
    expect(() => loadConfig({ ...PROD, ORIGIN_VERIFY_SECRET: '' })).toThrow(/ORIGIN_VERIFY_SECRET/);
    expect(() => loadConfig({ ...PROD, PUBLIC_ORIGIN: 'http://circle.example' })).toThrow(/PUBLIC_ORIGIN/);
  });

  it('in production, stores photos in S3 (MEDIA_BUCKET required); elsewhere it is optional', () => {
    expect(loadConfig(PROD).MEDIA_BUCKET).toBe('circle-media');
    expect(() => loadConfig({ ...PROD, MEDIA_BUCKET: '' })).toThrow(/MEDIA_BUCKET is required/);
    const local = loadConfig({ ...REQUIRED, MEDIA_DIR: '/tmp/m' });
    expect(local.MEDIA_BUCKET).toBeUndefined();
    expect(local.MEDIA_DIR).toBe('/tmp/m');
  });

  it('reads the pool size', () => {
    expect(loadConfig({ ...REQUIRED, DB_POOL_MAX: '2' }).DB_POOL_MAX).toBe(2);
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
    expect(message).toMatch(/CONTENT_DATABASE_URL/);
    expect(message).toMatch(/PUBLIC_ORIGIN/);
    expect(message).not.toContain('secret-password');
    expect(message).not.toContain('not a url');
  });
});
