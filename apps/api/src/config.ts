import { z } from 'zod';

/** An unset or empty variable counts as missing (so `KEY=` in `.env` means "not configured"). */
const optionalString = z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional());

/** Comma-separated account ids (spaces allowed); unset or empty = an empty list. */
const accountIdList = z.preprocess(
  (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : (v ?? [])),
  z.array(z.uuid()),
);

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
    /** Owner connection: migrations and the dev seed only (never given to the running API in production). */
    DATABASE_URL: optionalString,
    /** Role `circle_identity`: the only role that can read identity tables. */
    IDENTITY_DATABASE_URL: z.string().min(1),
    /** Role `circle_content`: content tables only; can never read identity. */
    CONTENT_DATABASE_URL: z.string().min(1),
    /** Connections per pool (identity and content each). Lambda handles one request at a time, so it uses 2. */
    DB_POOL_MAX: z.coerce.number().int().positive().default(10),
    /**
     * Behind CloudFront (production): the secret CloudFront sends in `x-origin-verify`. Requests
     * without it are refused, and the client IP comes from CloudFront. Unset on localhost.
     */
    ORIGIN_VERIFY_SECRET: optionalString,
    /** `dev` trusts the `X-Dev-User: <enrollment>` header (seeded accounts). Never in production. */
    AUTH_MODE: z.enum(['dev', 'off']).default('off'),
    /** Both optional: without them, Microsoft sign-in answers 503 and dev mode still works. */
    MICROSOFT_CLIENT_ID: optionalString,
    MICROSOFT_CLIENT_SECRET: optionalString,
    /**
     * Photos (media module): the private S3 bucket. Unset on localhost, where photos are files in
     * MEDIA_DIR (default `apps/api/.media`) served by the API itself. Required in production.
     */
    MEDIA_BUCKET: optionalString,
    MEDIA_DIR: optionalString,
    /**
     * The admin page (`/admin`, docs/TECH.md decision 29): account ids allowed in, comma-separated.
     * Empty = nobody. In production it lives in SSM (`/circle/prod/api/ADMIN_ACCOUNT_IDS`), so an
     * admin is added without a code change. Never sent to any browser.
     */
    ADMIN_ACCOUNT_IDS: accountIdList,
    /**
     * The admin page's System tab reads AWS (CloudWatch, Cost Explorer) only when this is set: the
     * API Lambda's own name (lambda.ts sets it from AWS_LAMBDA_FUNCTION_NAME). Unset on localhost,
     * where every AWS number is null.
     */
    STATS_FUNCTION_NAME: optionalString,
    /** CloudFront distribution id for traffic numbers (SSM, written by the stack). */
    STATS_DISTRIBUTION_ID: optionalString,
    /** Only alarms whose names start with this are listed (set by the stack). */
    STATS_ALARM_PREFIX: optionalString,
  })
  .refine((c) => !(c.AUTH_MODE === 'dev' && c.NODE_ENV === 'production'), {
    path: ['AUTH_MODE'],
    message: 'AUTH_MODE=dev is not allowed when NODE_ENV=production',
  })
  .refine((c) => c.NODE_ENV !== 'production' || c.ORIGIN_VERIFY_SECRET !== undefined, {
    path: ['ORIGIN_VERIFY_SECRET'],
    message: 'ORIGIN_VERIFY_SECRET is required when NODE_ENV=production',
  })
  .refine((c) => c.NODE_ENV !== 'production' || c.MEDIA_BUCKET !== undefined, {
    path: ['MEDIA_BUCKET'],
    message: 'MEDIA_BUCKET is required when NODE_ENV=production',
  })
  .refine((c) => c.NODE_ENV !== 'production' || c.PUBLIC_ORIGIN.startsWith('https://'), {
    path: ['PUBLIC_ORIGIN'],
    message: 'PUBLIC_ORIGIN must be https when NODE_ENV=production',
  });

export type Config = z.infer<typeof schema>;
export type AuthMode = Config['AUTH_MODE'];

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Names only, never values: some of these are secrets.
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ');
    // Our own rules' messages name settings, never values, so they're safe to show.
    const rules = parsed.error.issues.filter((i) => i.code === 'custom').map((i) => i.message);
    const hint = rules.length ? ` (${rules.join('; ')})` : '';
    throw new Error(`Invalid API config. Check apps/api/.env for: ${names}${hint}`);
  }
  return parsed.data;
}
