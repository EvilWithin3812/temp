import { GetParametersByPathCommand, type SSMClient } from '@aws-sdk/client-ssm';

/**
 * Production secrets live in AWS SSM Parameter Store under one path (e.g. `/circle/prod/api/`),
 * never in code, settings files or the Lambda's environment. Reads every parameter there
 * (SecureStrings decrypted) and returns them by name: `/circle/prod/api/IDENTITY_DATABASE_URL` → `IDENTITY_DATABASE_URL`.
 */
export async function readSsmParameters(ssm: Pick<SSMClient, 'send'>, path: string): Promise<Record<string, string>> {
  const values: Record<string, string> = {};
  let NextToken: string | undefined;
  do {
    const page = await ssm.send(new GetParametersByPathCommand({ Path: path, WithDecryption: true, NextToken }));
    for (const p of page.Parameters ?? []) {
      if (p.Name && p.Value !== undefined) values[p.Name.slice(p.Name.lastIndexOf('/') + 1)] = p.Value;
    }
    NextToken = page.NextToken;
  } while (NextToken);
  return values;
}
