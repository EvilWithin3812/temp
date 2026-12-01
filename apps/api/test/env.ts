/** Test connections. Defaults match a local brew Postgres; CI overrides them. */
export const testEnv = {
  databaseUrl: process.env.TEST_DATABASE_URL ?? 'postgres://localhost/circle_test',
  identityDatabaseUrl: process.env.TEST_IDENTITY_DATABASE_URL ?? 'postgres://circle_identity@localhost/circle_test',
  contentDatabaseUrl: process.env.TEST_CONTENT_DATABASE_URL ?? 'postgres://circle_content@localhost/circle_test',
};
