import type { GetParametersByPathCommand } from '@aws-sdk/client-ssm';
import { describe, expect, it } from 'vitest';
import { readSsmParameters } from './ssmEnv';

describe('readSsmParameters', () => {
  it('reads every page under the path, decrypted, keyed by the last name segment', async () => {
    const pages = [
      { Parameters: [{ Name: '/circle/prod/api/IDENTITY_DATABASE_URL', Value: 'postgres://i' }], NextToken: 't1' },
      { Parameters: [{ Name: '/circle/prod/api/PUBLIC_ORIGIN', Value: 'https://x.cloudfront.net' }] },
    ];
    const sent: GetParametersByPathCommand[] = [];
    const ssm = {
      send: async (cmd: GetParametersByPathCommand) => {
        sent.push(cmd);
        return pages[sent.length - 1]!;
      },
    };
    const values = await readSsmParameters(ssm as never, '/circle/prod/api/');
    expect(values).toEqual({ IDENTITY_DATABASE_URL: 'postgres://i', PUBLIC_ORIGIN: 'https://x.cloudfront.net' });
    expect(sent.map((c) => c.input)).toEqual([
      { Path: '/circle/prod/api/', WithDecryption: true, NextToken: undefined },
      { Path: '/circle/prod/api/', WithDecryption: true, NextToken: 't1' },
    ]);
  });
});
