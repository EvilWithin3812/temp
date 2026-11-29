import { z } from 'zod';

/** Everything the API reads from the environment, checked once at startup. See `.env.example`. */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Where this API is reachable from the browser. Microsoft redirects back to `${API_ORIGIN}/auth/microsoft/callback`. */
  API_ORIGIN: z.url().default('http://localhost:4000'),
  /** The web app. The only origin allowed to call the API with cookies. */
  WEB_ORIGIN: z.url().default('http://localhost:5173'),
  /** Owner connection, used only to run migrations. */
  DATABASE_URL: z.string().min(1),
  /** Connection as the `circle_identity` role: the only role that can read identity tables. */
  IDENTITY_DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  MICROSOFT_CLIENT_ID: z.string().min(1),
  MICROSOFT_CLIENT_SECRET: z.string().min(1),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Names only, never values: some of these are secrets.
    const missing = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid API config. Check apps/api/.env for: ${missing}`);
  }
  return parsed.data;
}
