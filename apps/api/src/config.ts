import { z } from 'zod';

/** An unset or empty variable counts as missing (so `KEY=` in `.env` means "not configured"). */
const optionalString = z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional());

/** Everything the API reads from the environment, checked once at startup. See `.env.example`. */
const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    /**
     * The origin the browser sees (in dev, the Vite server, which proxies `/api` to this API).
     * Used for the Microsoft redirect URI, the post-sign-in redirects and the Origin check.
     */
    PUBLIC_ORIGIN: z.url().default('http://localhost:5173'),
    /** Owner connection: migrations and the dev seed only. */
    DATABASE_URL: z.string().min(1),
    /** Role `circle_identity`: the only role that can read identity tables. */
    IDENTITY_DATABASE_URL: z.string().min(1),
    /** Role `circle_content`: content tables only; can never read identity. */
    CONTENT_DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
    /** `dev` trusts the `X-Dev-User: <enrollment>` header (seeded accounts). Never in production. */
    AUTH_MODE: z.enum(['dev', 'off']).default('off'),
    /** Both optional: without them, Microsoft sign-in answers 503 and dev mode still works. */
    MICROSOFT_CLIENT_ID: optionalString,
    MICROSOFT_CLIENT_SECRET: optionalString,
  })
  .refine((c) => !(c.AUTH_MODE === 'dev' && c.NODE_ENV === 'production'), {
    path: ['AUTH_MODE'],
    message: 'AUTH_MODE=dev is not allowed when NODE_ENV=production',
  });

export type Config = z.infer<typeof schema>;
export type AuthMode = Config['AUTH_MODE'];

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Names only, never values: some of these are secrets.
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ');
    const devInProd = parsed.error.issues.some((i) => i.path[0] === 'AUTH_MODE' && i.code === 'custom');
    const hint = devInProd ? ' (AUTH_MODE=dev is not allowed when NODE_ENV=production)' : '';
    throw new Error(`Invalid API config. Check apps/api/.env for: ${names}${hint}`);
  }
  return parsed.data;
}
