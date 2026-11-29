import { describe, expect, it } from 'vitest';
import { createApi } from './index';

const env = (vars: Partial<ImportMetaEnv>) => ({ MODE: 'test', ...vars }) as ImportMetaEnv;

describe('createApi', () => {
  it('uses the mock when no API URL is set, or when mocks are forced', () => {
    expect(createApi(env({})).auth.microsoft.kind).toBe('simulated');
    expect(createApi(env({ VITE_API_URL: 'https://api.test', VITE_USE_MOCKS: 'true' })).auth.microsoft.kind).toBe('simulated');
  });

  it('uses HTTP everywhere when an API URL is set without VITE_API_MODULES', async () => {
    const api = createApi(env({ VITE_API_URL: 'https://api.test' }));
    expect(api.auth.microsoft).toEqual({ kind: 'redirect', url: 'https://api.test/auth/microsoft/start' });
    await expect(api.feed.list({ topic: 'all' })).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('uses HTTP only for the listed modules; the rest is a signed-in mock', async () => {
    const api = createApi(env({ VITE_API_URL: 'https://api.test', VITE_API_MODULES: ' auth ,' }));
    expect(api.auth.microsoft.kind).toBe('redirect');
    expect((await api.feed.list({ topic: 'all' })).length).toBeGreaterThan(0);
    expect((await api.market.create({ title: 'Lamp', pricePaise: 10000, category: 'Hostel', condition: 'Good', photoLabels: [] })).seller).toBe('E23BBAU0107');
  });
});
