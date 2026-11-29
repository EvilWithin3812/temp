import type { RequestHandler } from 'express';
import type { Logger } from '../log';

/** One line per request: method, path WITHOUT the query string (it can carry one-time codes), status, time. */
export function requestLog(log: Logger): RequestHandler {
  return (req, res, next) => {
    const start = performance.now();
    // Read now: mounted routers strip their prefix from req.path while they handle the request.
    const { method, path } = req;
    res.on('finish', () => {
      log.info({ method, path, status: res.statusCode, ms: Math.round(performance.now() - start) }, 'request');
    });
    next();
  };
}
