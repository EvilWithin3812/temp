import { loadConfig } from './config';
import { createRuntime } from './runtime';

// Localhost: a long-running server. On AWS the same app runs through `lambda.ts`.
const config = loadConfig();
const { app, log, close } = createRuntime(config);
const server = app.listen(config.PORT, () =>
  log.info({ port: config.PORT, authMode: config.AUTH_MODE }, 'api listening on /api'),
);

function shutdown(signal: string) {
  log.info({ signal }, 'shutting down');
  server.close(() => {
    close().finally(() => process.exit(0));
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
