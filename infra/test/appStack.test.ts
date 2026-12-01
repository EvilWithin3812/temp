import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { AppStack } from '../lib/appStack';

const fixtureEntry = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/lambda.ts');
// Managed policy id of CloudFront's CachingDisabled.
const CACHING_DISABLED_ID = '4135ea2d-6df8-44a3-9df3-4b5a84be39ad';
// Managed policy id of CloudFront's CachingOptimized.
const CACHING_OPTIMIZED_ID = '658327ea-f89d-4fab-a63d-7e88639e58f6';

function synth(webDistDir: string | null): Template {
  // Skip bundling so tests stay fast and don't need esbuild output.
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
  const stack = new AppStack(app, 'Test', {
    env: { region: 'ap-south-1' },
    webDistDir,
    apiEntry: fixtureEntry,
  });
  return Template.fromStack(stack);
}

type Resource = { Type: string; Properties: Record<string, unknown> };

function only(template: Template, type: string): Resource {
  const all = Object.values(template.findResources(type)) as Resource[];
  expect(all).toHaveLength(1);
  return all[0]!;
}

function apiFunction(template: Template): Resource {
  return only(template, 'AWS::Lambda::Function');
}

describe('AppStack', () => {
  const template = synth(null);

  it('keeps both buckets (web, media) private, encrypted, retained and SSL-only', () => {
    const buckets = Object.values(template.findResources('AWS::S3::Bucket')) as (Resource & {
      DeletionPolicy: string;
    })[];
    expect(buckets).toHaveLength(2);
    for (const b of buckets) {
      expect(b.DeletionPolicy).toBe('Retain');
      expect(b.Properties.PublicAccessBlockConfiguration).toEqual({
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      });
      expect(JSON.stringify(b.Properties.BucketEncryption)).toContain('AES256');
    }
    const policies = Object.values(template.findResources('AWS::S3::BucketPolicy')) as Resource[];
    expect(policies).toHaveLength(2);
    for (const p of policies) {
      expect(JSON.stringify(p.Properties.PolicyDocument)).toContain('"aws:SecureTransport":"false"');
    }
  });

  it('lets phones PUT photos to the media bucket (presigned) and expires raw uploads after 2 days', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      CorsConfiguration: {
        CorsRules: [{ AllowedMethods: ['PUT'], AllowedOrigins: ['*'], AllowedHeaders: ['Content-Type'], MaxAge: 3600 }],
      },
      LifecycleConfiguration: {
        Rules: [Match.objectLike({ Prefix: 'uploads/', ExpirationInDays: 2, Status: 'Enabled' })],
      },
    });
  });

  it('keeps the web bucket private and SSL-only', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
    template.hasResource('AWS::S3::Bucket', { DeletionPolicy: 'Retain' });
    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Deny',
            Condition: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ]),
      },
    });
  });

  it('runs the API on Node 22 arm64 with no secrets in the environment', () => {
    const fn = apiFunction(template);
    expect(fn.Properties.Runtime).toBe('nodejs22.x');
    expect(fn.Properties.Architectures).toEqual(['arm64']);
    const vars = (fn.Properties.Environment as { Variables: Record<string, string> }).Variables;
    expect(vars).toMatchObject({
      NODE_ENV: 'production',
      AUTH_MODE: 'off',
      SSM_PARAMETER_PATH: '/circle/prod/api/',
    });
    expect(vars.MEDIA_BUCKET).toEqual({ Ref: expect.stringMatching(/^MediaBucket/) });
    for (const key of Object.keys(vars)) {
      expect(key).not.toMatch(/DATABASE|SECRET|PUBLIC_ORIGIN/);
    }
  });

  it('gives the API 512 MB and 30 s: enough to read and check a 40 MB video upload', () => {
    const fn = apiFunction(template);
    expect(fn.Properties.MemorySize).toBe(512);
    expect(fn.Properties.Timeout).toBe(30);
  });

  it('keeps API logs for 14 days', () => {
    template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 14 });
  });

  it('gives the API only SSM read access under its path and object access to the media bucket', () => {
    const policy = only(template, 'AWS::IAM::Policy');
    const statements = (policy.Properties.PolicyDocument as { Statement: Record<string, unknown>[] })
      .Statement;
    const actions = statements.flatMap((s) => [s.Action].flat());
    expect(actions.sort()).toEqual(
      [
        'ssm:GetParameter',
        'ssm:GetParameters',
        'ssm:GetParametersByPath',
        's3:GetObject',
        's3:PutObject',
        's3:DeleteObject',
        's3:ListBucket',
      ].sort(),
    );
    const resources = JSON.stringify(statements.map((s) => s.Resource));
    expect(resources).not.toMatch(/"\*"/);
    expect(resources).toContain(':parameter/circle/prod/api"');
    // GetParametersByPath is asked for `/circle/prod/api/`, which IAM matches with the trailing slash.
    expect(resources).toContain(':parameter/circle/prod/api/"');
    expect(resources).toContain(':parameter/circle/prod/api/*"');
    const s3 = statements.filter((s) => [s.Action].flat().some((a) => String(a).startsWith('s3:')));
    for (const st of s3) expect(JSON.stringify(st.Resource)).toContain('MediaBucket');
  });

  it('serves /media/* from the media bucket through OAC: cached, GET/HEAD only, https', () => {
    const dist = only(template, 'AWS::CloudFront::Distribution');
    const config = dist.Properties.DistributionConfig as Record<string, unknown>;
    const behaviors = config.CacheBehaviors as Record<string, unknown>[];
    const media = behaviors.find((b) => b.PathPattern === '/media/*')!;
    expect(media).toMatchObject({
      CachePolicyId: CACHING_OPTIMIZED_ID,
      AllowedMethods: ['GET', 'HEAD'],
      ViewerProtocolPolicy: 'redirect-to-https',
    });
    const origin = (config.Origins as Record<string, unknown>[]).find((o) => o.Id === media.TargetOriginId)!;
    expect(JSON.stringify(origin.DomainName)).toContain('MediaBucket');
    expect(origin.OriginAccessControlId).toBeDefined();
  });

  it('serves videos from /media/* too: no extension filter, function or header policy that would block Range', () => {
    const dist = only(template, 'AWS::CloudFront::Distribution');
    const config = dist.Properties.DistributionConfig as Record<string, unknown>;
    const behaviors = (config.CacheBehaviors as Record<string, unknown>[]).filter((b) =>
      String(b.PathPattern).startsWith('/media'),
    );
    // One behavior for every file under /media (jpg and mp4), not one per image type.
    expect(behaviors.map((b) => b.PathPattern)).toEqual(['/media/*']);
    const media = behaviors[0]!;
    // CloudFront answers Range requests from S3 origins itself; nothing here may strip or rewrite them.
    expect(media.FunctionAssociations).toBeUndefined();
    expect(media.LambdaFunctionAssociations).toBeUndefined();
    expect(media.OriginRequestPolicyId).toBeUndefined();
    expect(media.CachePolicyId).toBe(CACHING_OPTIMIZED_ID);
  });

  it('exposes the API through an unauthenticated function URL', () => {
    template.hasResourceProperties('AWS::Lambda::Url', { AuthType: 'NONE' });
  });

  it('routes /api/* uncached, all methods, with the secret origin header from a parameter', () => {
    const dist = only(template, 'AWS::CloudFront::Distribution');
    const config = dist.Properties.DistributionConfig as Record<string, unknown>;
    expect(config.CustomErrorResponses).toBeUndefined();

    const behaviors = config.CacheBehaviors as Record<string, unknown>[];
    const apiBehavior = behaviors.find((b) => b.PathPattern === '/api/*')!;
    expect(apiBehavior.CachePolicyId).toBe(CACHING_DISABLED_ID);
    expect(apiBehavior.AllowedMethods).toEqual(
      expect.arrayContaining(['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE']),
    );

    const apiOrigin = (config.Origins as Record<string, unknown>[]).find(
      (o) => o.Id === apiBehavior.TargetOriginId,
    )!;
    const headers = apiOrigin.OriginCustomHeaders as { HeaderName: string; HeaderValue: unknown }[];
    const verify = headers.find((h) => h.HeaderName === 'x-origin-verify')!;
    const ref = (verify.HeaderValue as { Ref?: string }).Ref;
    expect(typeof ref).toBe('string');
    const parameters = template.toJSON().Parameters as Record<string, { Type: string; Default: string }>;
    expect(parameters[ref!]).toMatchObject({
      Type: 'AWS::SSM::Parameter::Value<String>',
      Default: '/circle/prod/api/ORIGIN_VERIFY_SECRET',
    });
  });

  it('sends shared post links (/p/*) to the API origin: GET/HEAD, https, secret header, no SPA rewrite', () => {
    const dist = only(template, 'AWS::CloudFront::Distribution');
    const config = dist.Properties.DistributionConfig as Record<string, unknown>;
    const behaviors = config.CacheBehaviors as Record<string, unknown>[];
    const share = behaviors.find((b) => b.PathPattern === '/p/*')!;
    const apiBehavior = behaviors.find((b) => b.PathPattern === '/api/*')!;
    expect(share).toMatchObject({
      AllowedMethods: ['GET', 'HEAD'],
      ViewerProtocolPolicy: 'redirect-to-https',
      // The same origin (function URL with x-origin-verify) and origin request policy as /api/*.
      TargetOriginId: apiBehavior.TargetOriginId,
      OriginRequestPolicyId: apiBehavior.OriginRequestPolicyId,
    });
    expect(share.FunctionAssociations).toBeUndefined();
    expect(share.LambdaFunctionAssociations).toBeUndefined();
    // The SPA rewrite stays on the default behavior only.
    const functions = Object.keys(template.findResources('AWS::CloudFront::Function'));
    expect(functions).toHaveLength(1);
    expect(JSON.stringify(behaviors)).not.toContain(functions[0]);
    const origins = (config.Origins as Record<string, unknown>[]).filter((o) => JSON.stringify(o).includes('x-origin-verify'));
    expect(origins).toHaveLength(1);
  });

  it('caches shared post pages by path only, for at most 5 minutes', () => {
    const dist = only(template, 'AWS::CloudFront::Distribution');
    const behaviors = (dist.Properties.DistributionConfig as Record<string, unknown>).CacheBehaviors as Record<string, unknown>[];
    const share = behaviors.find((b) => b.PathPattern === '/p/*')!;
    const policies = template.findResources('AWS::CloudFront::CachePolicy');
    const [logicalId, policy] = Object.entries(policies).find(([id]) => JSON.stringify(share.CachePolicyId).includes(id))! as [
      string,
      Resource,
    ];
    expect(logicalId).toContain('SharePreviewCache');
    expect(policy.Properties.CachePolicyConfig).toMatchObject({
      MinTTL: 0,
      DefaultTTL: 300,
      MaxTTL: 300,
      ParametersInCacheKeyAndForwardedToOrigin: {
        CookiesConfig: { CookieBehavior: 'none' },
        HeadersConfig: { HeaderBehavior: 'none' },
        QueryStringsConfig: { QueryStringBehavior: 'none' },
      },
    });
  });

  it('forwards exactly four headers to the API (never Host)', () => {
    template.hasResourceProperties('AWS::CloudFront::OriginRequestPolicy', {
      OriginRequestPolicyConfig: Match.objectLike({
        HeadersConfig: {
          HeaderBehavior: 'whitelist',
          Headers: ['origin', 'content-type', 'accept', 'cloudfront-viewer-address'],
        },
        CookiesConfig: { CookieBehavior: 'all' },
        QueryStringsConfig: { QueryStringBehavior: 'all' },
      }),
    });
  });

  it('publishes PUBLIC_ORIGIN to SSM', () => {
    template.hasResourceProperties('AWS::SSM::Parameter', {
      Name: '/circle/prod/api/PUBLIC_ORIGIN',
      Type: 'String',
    });
  });

  it('skips the web upload without a build', () => {
    template.resourceCountIs('Custom::CDKBucketDeployment', 0);
  });

  it('uploads the web build when one exists', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'circle-web-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
    try {
      synth(dir).hasResourceProperties('Custom::CDKBucketDeployment', {
        DistributionPaths: ['/*'],
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
