import { createApp } from './app';
import { systemClock } from './clock';
import { loadConfig } from './config';
import { createPgRepositories, createServices } from './container';
import { createPool } from './db/pool';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const services = createServices(createPgRepositories(pool), systemClock);
const app = createApp({ services, authMode: config.authMode });

const server = app.listen(config.port, () => {
  console.warn(`Circle API on http://localhost:${config.port}/api (auth: ${config.authMode})`);
});

function shutdown() {
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
