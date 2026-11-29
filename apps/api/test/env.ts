/** Test connections. Defaults match a local brew Postgres/Redis; CI overrides them. */
export const testEnv = {
  databaseUrl: process.env.TEST_DATABASE_URL ?? 'postgres://localhost/circle_test',
  identityDatabaseUrl: process.env.TEST_IDENTITY_DATABASE_URL ?? 'postgres://circle_identity@localhost/circle_test',
  contentDatabaseUrl: process.env.TEST_CONTENT_DATABASE_URL ?? 'postgres://circle_content@localhost/circle_test',
  redisUrl: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1',
};
