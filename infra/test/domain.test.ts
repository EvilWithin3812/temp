import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { API_PARAMETER_PATH, AppStack, viewerRequestCode } from '../lib/appStack';

/** The site on its own domain (decision 46). */
const fixtureEntry = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/lambda.ts');
const DOMAIN = {
  name: 'cirxle.in',
  certificateArn: 'arn:aws:acm:us-east-1:111111111111:certificate/test',
  hostedZoneId: 'ZTEST',
};

function synth(): Template {
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
  const stack = new AppStack(app, 'Test', {
    env: { region: 'ap-south-1' },
    webDistDir: null,
    apiEntry: fixtureEntry,
    healthCheckEntry: fixtureEntry,
    dailyReportEntry: fixtureEntry,
    domain: DOMAIN,
  });
  return Template.fromStack(stack);
}

type Querystring = Record<string, { value: string; multiValue?: Array<{ value: string }> }>;
type Result = { uri?: string; statusCode?: number; headers?: { location?: { value: string } } };

/** Runs a CloudFront function's code the way CloudFront calls it. */
function run(code: string, host: string, uri: string, querystring: Querystring = {}): Result {
  const handler = new Function(`${code}; return handler;`)() as (event: unknown) => Result;
  return handler({ request: { uri, querystring, headers: { host: { value: host } } } });
}

describe('site domain', () => {
  it('CloudFront answers on the domain and www with the us-east-1 certificate', () => {
    synth().hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Aliases: ['cirxle.in', 'www.cirxle.in'],
        ViewerCertificate: Match.objectLike({ AcmCertificateArn: DOMAIN.certificateArn, SslSupportMethod: 'sni-only' }),
      }),
    });
  });

  it('the domain and www point at CloudFront (IPv4 and IPv6)', () => {
    const t = synth();
    for (const type of ['A', 'AAAA']) {
      for (const name of ['cirxle.in.', 'www.cirxle.in.']) {
        t.hasResourceProperties('AWS::Route53::RecordSet', {
          HostedZoneId: 'ZTEST',
          Name: name,
          Type: type,
          AliasTarget: Match.objectLike({ HostedZoneId: Match.anyValue() }),
        });
      }
    }
  });

  it('the API and the health check use https://cirxle.in', () => {
    const t = synth();
    t.hasResourceProperties('AWS::SSM::Parameter', { Name: `${API_PARAMETER_PATH}PUBLIC_ORIGIN`, Value: 'https://cirxle.in' });
    t.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: Match.objectLike({ HEALTH_URL: 'https://cirxle.in/api/health' }) },
    });
  });

  it('share links (/p/*, /s/*) redirect other hosts too', () => {
    const config = Object.values(synth().findResources('AWS::CloudFront::Distribution'))[0] as {
      Properties: { DistributionConfig: { CacheBehaviors: Array<{ PathPattern: string; FunctionAssociations?: unknown[] }> } };
    };
    for (const pattern of ['/p/*', '/s/*']) {
      const behavior = config.Properties.DistributionConfig.CacheBehaviors.find((b) => b.PathPattern === pattern);
      expect(behavior?.FunctionAssociations).toHaveLength(1);
    }
  });
});

describe('viewer-request function', () => {
  const page = viewerRequestCode({ domain: 'cirxle.in', spa: true });

  it('sends www and the old address to the same path on https://cirxle.in, keeping the query', () => {
    expect(run(page, 'www.cirxle.in', '/post/p2')).toMatchObject({
      statusCode: 301,
      headers: { location: { value: 'https://cirxle.in/post/p2' } },
    });
    const old = run(viewerRequestCode({ domain: 'cirxle.in', spa: false }), 'd20f0ty5kzhf3g.cloudfront.net', '/p/abc/card.png', {
      v: { value: '1f2e' },
      flag: { value: '' },
    });
    expect(old.headers?.location?.value).toBe('https://cirxle.in/p/abc/card.png?v=1f2e&flag');
  });

  it('on cirxle.in, app routes go to index.html and files are left alone', () => {
    expect(run(page, 'cirxle.in', '/plans')).toEqual(expect.objectContaining({ uri: '/index.html' }));
    expect(run(page, 'cirxle.in', '/assets/app.js')).toEqual(expect.objectContaining({ uri: '/assets/app.js' }));
  });

  it('without a domain it only rewrites app routes (no redirect)', () => {
    const code = viewerRequestCode({ spa: true });
    expect(run(code, 'd20f0ty5kzhf3g.cloudfront.net', '/plans')).toEqual(expect.objectContaining({ uri: '/index.html' }));
  });
});
