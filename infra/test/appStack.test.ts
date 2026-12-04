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
    healthCheckEntry: fixtureEntry,
    dailyReportEntry: fixtureEntry,
  });
  return Template.fromStack(stack);
}

type Resource = { Type: string; Properties: Record<string, unknown> };

function only(template: Template, type: string): Resource {
  const all = Object.values(template.findResources(type)) as Resource[];
  expect(all).toHaveLength(1);
  return all[0]!;
}

/** A Lambda function by its construct id (`Api`, `HealthCheck`, `DailyReport`). */
function lambdaNamed(template: Template, id: string): Resource & { logicalId: string } {
  const all = Object.entries(template.findResources('AWS::Lambda::Function')).filter(([logicalId]) =>
    new RegExp(`^${id}[0-9A-F]{8}$`).test(logicalId),
  );
  expect(all).toHaveLength(1);
  const [logicalId, resource] = all[0]!;
  return { ...(resource as Resource), logicalId };
}

function apiFunction(template: Template): Resource {
  return lambdaNamed(template, 'Api');
}

type Statement = { Action: string | string[]; Resource: unknown; Condition?: unknown; Effect: string };

/** The statements of the inline policy on a function's role. */
function statementsOf(template: Template, fn: Resource): Statement[] {
  const role = (fn.Properties.Role as { 'Fn::GetAtt': [string, string] })['Fn::GetAtt'][0];
  const policies = (Object.values(template.findResources('AWS::IAM::Policy')) as Resource[]).filter((p) =>
    JSON.stringify(p.Properties.Roles).includes(`"${role}"`),
  );
  expect(policies).toHaveLength(1);
  return (policies[0]!.Properties.PolicyDocument as { Statement: Statement[] }).Statement;
}

const actionsOf = (statements: Statement[]) => statements.flatMap((s) => [s.Action].flat()).sort();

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

  it('gives the API only SSM read access under its path, object access to the media bucket and the admin page reads', () => {
    const all = statementsOf(template, apiFunction(template));
    expect(actionsOf(all)).toEqual(
      [
        'ssm:GetParameter',
        'ssm:GetParameters',
        'ssm:GetParametersByPath',
        's3:GetObject',
        's3:PutObject',
        's3:DeleteObject',
        's3:ListBucket',
        'cloudwatch:GetMetricData',
        'cloudwatch:DescribeAlarmHistory',
        'ce:GetCostAndUsage',
        'ce:GetCostForecast',
      ].sort(),
    );
    // "*" only for the read-only admin numbers (AWS has no resource-level permissions for them).
    const wildcard = all.filter((s) => JSON.stringify(s.Resource) === '"*"');
    expect(actionsOf(wildcard)).toEqual(
      ['ce:GetCostAndUsage', 'ce:GetCostForecast', 'cloudwatch:DescribeAlarmHistory', 'cloudwatch:GetMetricData'].sort(),
    );
    const statements = all.filter((s) => !wildcard.includes(s));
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

  it.each(['/p/*', '/s/*'])('sends shared links (%s) to the API origin: GET/HEAD, https, secret header, no SPA rewrite', (path) => {
    const dist = only(template, 'AWS::CloudFront::Distribution');
    const config = dist.Properties.DistributionConfig as Record<string, unknown>;
    const behaviors = config.CacheBehaviors as Record<string, unknown>[];
    const share = behaviors.find((b) => b.PathPattern === path)!;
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

  it('caches shared links (/p and /s) by path and the card hash `v` only, for at most 5 minutes', () => {
    const dist = only(template, 'AWS::CloudFront::Distribution');
    const behaviors = (dist.Properties.DistributionConfig as Record<string, unknown>).CacheBehaviors as Record<string, unknown>[];
    const share = behaviors.find((b) => b.PathPattern === '/p/*')!;
    expect(behaviors.find((b) => b.PathPattern === '/s/*')!.CachePolicyId).toEqual(share.CachePolicyId);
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
        QueryStringsConfig: { QueryStringBehavior: 'whitelist', QueryStrings: ['v'] },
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

  describe('admin page, alerts and jobs (decision 29)', () => {
    type Alarm = Resource & { Properties: Record<string, unknown> };
    const alarms = () => Object.values(template.findResources('AWS::CloudWatch::Alarm')) as Alarm[];
    const alarmNamed = (name: string) => alarms().find((a) => a.Properties.AlarmName === name)!;
    const topicRef = () => {
      const [id] = Object.keys(template.findResources('AWS::SNS::Topic'));
      return id!;
    };
    const envOf = (fn: Resource) => (fn.Properties.Environment as { Variables: Record<string, unknown> }).Variables;

    it('has one alerts topic, circle-alerts, with no subscriptions in code, and outputs its ARN', () => {
      template.resourceCountIs('AWS::SNS::Topic', 1);
      template.hasResourceProperties('AWS::SNS::Topic', { TopicName: 'circle-alerts' });
      template.resourceCountIs('AWS::SNS::Subscription', 0);
      template.hasOutput('AlertsTopicArn', { Value: { Ref: topicRef() } });
    });

    it('alarms on 10 or more API errors in 5 minutes, to the topic', () => {
      const a = alarmNamed('circle-api-errors');
      expect(a.Properties).toMatchObject({
        Namespace: 'AWS/Lambda',
        MetricName: 'Errors',
        Statistic: 'Sum',
        Period: 300,
        Threshold: 10,
        EvaluationPeriods: 1,
        ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        AlarmActions: [{ Ref: topicRef() }],
      });
      expect(JSON.stringify(a.Properties.Dimensions)).toContain(apiFunctionLogicalId());
    });

    it('alarms when the site is down: Up < 1 for 2 of 2 five-minute periods, missing data breaching', () => {
      expect(alarmNamed('circle-site-down').Properties).toMatchObject({
        Namespace: 'Circle/Health',
        MetricName: 'Up',
        Statistic: 'Minimum',
        Period: 300,
        Threshold: 1,
        EvaluationPeriods: 2,
        DatapointsToAlarm: 2,
        ComparisonOperator: 'LessThanThreshold',
        TreatMissingData: 'breaching',
        AlarmActions: [{ Ref: topicRef() }],
      });
    });

    it('has exactly the two alarms, both named with the circle- prefix the admin page lists (no cross-region CloudFront alarm)', () => {
      expect(alarms().map((a) => a.Properties.AlarmName).sort()).toEqual(['circle-api-errors', 'circle-site-down']);
      expect(JSON.stringify(alarms())).not.toContain('AWS/CloudFront');
      expect(envOf(apiFunction(template)).STATS_ALARM_PREFIX).toBe('circle-');
    });

    it('runs the health check every 5 minutes against /api/health through CloudFront', () => {
      const fn = lambdaNamed(template, 'HealthCheck');
      expect(JSON.stringify(envOf(fn).HEALTH_URL)).toContain('/api/health');
      expect(JSON.stringify(envOf(fn).HEALTH_URL)).toContain('DomainName');
      const rule = scheduleFor(fn.logicalId);
      expect(rule.Properties.ScheduleExpression).toBe('rate(5 minutes)');
    });

    it('lets the health check only put metrics, in its own namespace', () => {
      const statements = statementsOf(template, lambdaNamed(template, 'HealthCheck'));
      expect(statements).toEqual([
        expect.objectContaining({
          Action: 'cloudwatch:PutMetricData',
          Resource: '*',
          Condition: { StringEquals: { 'cloudwatch:namespace': 'Circle/Health' } },
        }),
      ]);
    });

    it('runs the daily report at 09:00 IST (03:30 UTC)', () => {
      const rule = scheduleFor(lambdaNamed(template, 'DailyReport').logicalId);
      expect(rule.Properties.ScheduleExpression).toBe('cron(30 3 * * ? *)');
    });

    it('gives the daily report least privilege: one secret, its milestone, publish to the topic only, read-only numbers', () => {
      const statements = statementsOf(template, lambdaNamed(template, 'DailyReport'));
      expect(actionsOf(statements)).toEqual(
        ['ce:GetCostAndUsage', 'cloudwatch:GetMetricData', 'sns:Publish', 'ssm:GetParameter', 'ssm:PutParameter'].sort(),
      );
      const by = (action: string) => statements.filter((st) => [st.Action].flat().includes(action));
      expect(by('sns:Publish').map((st) => st.Resource)).toEqual([{ Ref: topicRef() }]);
      const read = JSON.stringify(by('ssm:GetParameter').map((st) => st.Resource));
      expect(read).toContain(':parameter/circle/prod/api/IDENTITY_DATABASE_URL"');
      expect(read).toContain(':parameter/circle/prod/stats/LAST_MILESTONE"');
      expect(read).not.toContain('CONTENT_DATABASE_URL');
      expect(read).not.toMatch(/\/\*"|api\/"/);
      expect(JSON.stringify(by('ssm:PutParameter').map((st) => st.Resource))).toContain(':parameter/circle/prod/stats/LAST_MILESTONE"');
      expect(JSON.stringify(by('ssm:PutParameter').map((st) => st.Resource))).not.toContain('circle/prod/api');
      for (const st of statements.filter((x) => JSON.stringify(x.Resource) === '"*"')) {
        expect([st.Action].flat().sort()).toEqual(['ce:GetCostAndUsage', 'cloudwatch:GetMetricData']);
      }
    });

    it('keeps secrets out of every function environment (the daily report gets parameter names only)', () => {
      for (const id of ['Api', 'HealthCheck', 'DailyReport']) {
        const vars = envOf(lambdaNamed(template, id));
        for (const [key, value] of Object.entries(vars)) {
          expect(key).not.toMatch(/SECRET|PASSWORD|TOKEN|^(IDENTITY|CONTENT)_DATABASE_URL$|^DATABASE_URL$/);
          expect(JSON.stringify(value)).not.toMatch(/postgres:\/\//);
        }
      }
      expect(envOf(lambdaNamed(template, 'DailyReport'))).toMatchObject({
        IDENTITY_DATABASE_URL_PARAMETER: '/circle/prod/api/IDENTITY_DATABASE_URL',
        MILESTONE_PARAMETER: '/circle/prod/stats/LAST_MILESTONE',
        TOPIC_ARN: { Ref: topicRef() },
      });
    });

    it('publishes the distribution id to SSM for the API (an env var would be circular)', () => {
      const params = Object.values(template.findResources('AWS::SSM::Parameter')) as Resource[];
      const param = params.find((p) => p.Properties.Name === '/circle/prod/api/STATS_DISTRIBUTION_ID')!;
      expect(param.Properties).toMatchObject({ Type: 'String', Value: { Ref: expect.stringMatching(/^Distribution/) } });
      expect(Object.keys(envOf(apiFunction(template)))).not.toContain('STATS_DISTRIBUTION_ID');
    });

    it('keeps job logs for 14 days', () => {
      const groups = Object.values(template.findResources('AWS::Logs::LogGroup')) as Resource[];
      expect(groups).toHaveLength(3);
      for (const g of groups) expect(g.Properties.RetentionInDays).toBe(14);
    });

    function apiFunctionLogicalId(): string {
      return lambdaNamed(template, 'Api').logicalId;
    }

    function scheduleFor(functionLogicalId: string): Resource {
      const rules = (Object.values(template.findResources('AWS::Events::Rule')) as Resource[]).filter((r) =>
        JSON.stringify(r.Properties.Targets).includes(`"${functionLogicalId}"`),
      );
      expect(rules).toHaveLength(1);
      return rules[0]!;
    }
  });

  it('runs the chat clean-up on the API function every hour', () => {
    const rules = Object.values(template.findResources('AWS::Events::Rule')) as Resource[];
    const cleanup = rules.find((r) => JSON.stringify(r).includes('chat-cleanup'))!;
    expect(cleanup.Properties.ScheduleExpression).toBe('rate(1 hour)');
    const target = (cleanup.Properties.Targets as Array<Record<string, unknown>>)[0]!;
    expect(JSON.parse(target.Input as string)).toEqual({ job: 'chat-cleanup' });
    expect(JSON.stringify(target.Arn)).toContain('Api');
  });
});
