import { SSMClient } from '@aws-sdk/client-ssm';
import serverlessExpress from '@codegenie/serverless-express';
import type { Context, Handler } from 'aws-lambda';
import type { RequestListener } from 'node:http';
import { loadConfig } from './config';
import { systemClock } from './clock';
import { runChatCleanup } from './jobs/chatCleanup';
import { createRuntime, type Runtime } from './runtime';
import { readSsmParameters } from './ssmEnv';

/**
 * The AWS Lambda entry (docs/TECH.md → Hosting): the same Express app as `server.ts`, reached
 * through CloudFront → Lambda function URL. On a cold start it reads the secrets from SSM
 * (`SSM_PARAMETER_PATH`), checks the config, opens the pools (2 connections each, since one Lambda
 * handles one request at a time) and keeps them for the next requests.
 */
export function toLambdaHandler(app: RequestListener): Handler {
  // Images (Lost & Found photos) go back base64-encoded; JSON and text as they are.
  return serverlessExpress({ app, binarySettings: { contentTypes: ['image/*'] } });
}

/** The hourly EventBridge rule's input (infra `ChatCleanupSchedule`); HTTP events never look like this. */
const isChatCleanup = (event: unknown): boolean =>
  typeof event === 'object' && event !== null && (event as { job?: unknown }).job === 'chat-cleanup';

async function start(): Promise<{ http: Handler; runtime: Runtime }> {
  const path = process.env.SSM_PARAMETER_PATH;
  if (!path) throw new Error('SSM_PARAMETER_PATH is not set.');
  const secrets = await readSsmParameters(new SSMClient({}), path);
  // The Lambda's own settings (NODE_ENV, AUTH_MODE) win over anything stored in SSM.
  // The admin page reads this function's own CloudWatch numbers (an env var set by Lambda itself;
  // the stack can't pass its own name without a circular reference).
  const config = loadConfig({
    DB_POOL_MAX: '2',
    STATS_FUNCTION_NAME: process.env.AWS_LAMBDA_FUNCTION_NAME,
    ...secrets,
    ...process.env,
  });
  const runtime = createRuntime(config);
  return { http: toLambdaHandler(runtime.app), runtime };
}

let started: Promise<{ http: Handler; runtime: Runtime }> | undefined;

export const handler: Handler = async (event: unknown, context: Context) => {
  // A failed start isn't cached, so the next request tries again.
  started ??= start().catch((err: unknown) => {
    started = undefined;
    throw err;
  });
  const { http, runtime } = await started;
  // The hourly chat clean-up (decision 45) runs here, with the same services and pools.
  if (isChatCleanup(event)) return runChatCleanup({ ...runtime.services, log: runtime.log }, systemClock());
  return http(event, context, () => undefined);
};
