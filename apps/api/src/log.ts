import { pino, type DestinationStream, type Logger } from 'pino';

/**
 * Logs never carry identity next to content (docs/PRODUCT.md → Privacy). As a backstop, anything
 * that could hold a secret or an identity is blanked even if someone logs it by mistake.
 */
const REDACT = [
  'email', '*.email', 'name', '*.name', 'fullName', '*.fullName', 'oid', '*.oid',
  'token', '*.token', 'idToken', '*.idToken', 'code', '*.code', 'cookie', '*.cookie',
  'authorization', '*.authorization', 'headers', '*.headers', 'enrollment', '*.enrollment',
];

export function createLogger(level = 'info', destination?: DestinationStream): Logger {
  return pino({ level, redact: { paths: REDACT, censor: '[redacted]' } }, destination);
}

export type { Logger };
