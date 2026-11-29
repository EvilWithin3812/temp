import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  /** Required by the Postgres pool (server, migrate, seed). Tests don't need it. */
  DATABASE_URL: z.string().min(1).optional(),
  AUTH_MODE: z.enum(['dev', 'off']).default('off'),
  NODE_ENV: z.string().default('development'),
});

export type AuthMode = z.infer<typeof envSchema>['AUTH_MODE'];

export interface Config {
  port: number;
  databaseUrl: string | undefined;
  authMode: AuthMode;
  nodeEnv: string;
}

/** Reads and checks the environment. Throws (refusing to start) on bad or unsafe settings. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Invalid environment: ${issue ? `${issue.path.join('.')}: ${issue.message}` : 'unknown'}`);
  }
  const e = parsed.data;
  if (e.AUTH_MODE === 'dev' && e.NODE_ENV === 'production') {
    throw new Error('AUTH_MODE=dev is not allowed when NODE_ENV=production');
  }
  return { port: e.PORT, databaseUrl: e.DATABASE_URL, authMode: e.AUTH_MODE, nodeEnv: e.NODE_ENV };
}
