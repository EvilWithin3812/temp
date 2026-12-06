import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Construct } from 'constructs';
import {
  ArnFormat,
  CfnOutput,
  Duration,
  RemovalPolicy,
  Stack,
  type StackProps,
  aws_certificatemanager as acm,
  aws_cloudfront as cloudfront,
  aws_cloudfront_origins as origins,
  aws_cloudwatch as cloudwatch,
  aws_cloudwatch_actions as cwActions,
  aws_events as events,
  aws_events_targets as targets,
  aws_iam as iam,
  aws_lambda as lambda,
  aws_lambda_nodejs as nodejs,
  aws_logs as logs,
  aws_route53 as route53,
  aws_route53_targets as route53Targets,
  aws_s3 as s3,
  aws_s3_deployment as s3deploy,
  aws_sns as sns,
  aws_ssm as ssm,
} from 'aws-cdk-lib';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** SSM path the API reads its config and secrets from at cold start. */
export const API_PARAMETER_PATH = '/circle/prod/api/';
/** Where the daily report remembers the last account milestone it announced (no double emails). */
export const MILESTONE_PARAMETER = '/circle/prod/stats/LAST_MILESTONE';
/** Every Circle alarm's name starts with this; the admin page lists only these. */
export const ALARM_PREFIX = 'circle-';
/** The "site down" metric the health check publishes (apps/api/src/jobs/healthCheck.ts). */
export const HEALTH_NAMESPACE = 'Circle/Health';
export const HEALTH_METRIC = 'Up';

export interface AppStackProps extends StackProps {
  /** Built web app (`apps/web/dist`), or null to skip uploading it. */
  readonly webDistDir: string | null;
  /** Lambda entry file. Defaults to `apps/api/src/lambda.ts`; tests point it at a fixture. */
  readonly apiEntry?: string;
  /** Health check job entry. Defaults to `apps/api/src/jobs/healthCheck.ts`. */
  readonly healthCheckEntry?: string;
  /** Daily report job entry. Defaults to `apps/api/src/jobs/dailyReport.ts`. */
  readonly dailyReportEntry?: string;
  /** The site's own domain. Without it the site is only on the `*.cloudfront.net` address (tests). */
  readonly domain?: SiteDomain;
}

/**
 * The site's domain (docs/TECH.md decision 46). Registered at GoDaddy; its DNS is a Route 53 zone and
 * its certificate is in ACM us-east-1 (CloudFront only takes certificates from there). Both were made
 * once by hand, so their ids are passed in rather than created here.
 */
export interface SiteDomain {
  /** The bare domain the site answers on, e.g. `cirxle.in`; `www.` redirects to it. */
  readonly name: string;
  /** ACM certificate in us-east-1 covering `name` and `www.name`. */
  readonly certificateArn: string;
  /** Route 53 hosted zone of `name`. */
  readonly hostedZoneId: string;
}

/** The API and its jobs are bundled the same way (ESM, Node 22, AWS SDK from the runtime). */
const BUNDLING: nodejs.BundlingOptions = {
  format: nodejs.OutputFormat.ESM,
  target: 'node22',
  minify: true,
  sourceMap: true,
  mainFields: ['module', 'main'],
  externalModules: ['@aws-sdk/*', 'pg-native'],
  // CommonJS dependencies inside an ESM bundle still call require().
  banner: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
};

/**
 * The API also draws shared-link cards (apps/api/src/http/shareCard.ts, decision 42): its WebAssembly
 * renderer and the Inter font files go next to the bundle in `share-card/`, where the code looks first.
 * `inputDir` is the repo root (npm workspaces hoist these packages there).
 */
const API_BUNDLING: nodejs.BundlingOptions = {
  ...BUNDLING,
  commandHooks: {
    beforeBundling: () => [],
    beforeInstall: () => [],
    afterBundling: (inputDir: string, outputDir: string) => [
      `mkdir -p "${outputDir}/share-card"`,
      `cp "${inputDir}/node_modules/@resvg/resvg-wasm/index_bg.wasm" "${outputDir}/share-card/resvg.wasm"`,
      `cp "${inputDir}/node_modules/@fontsource/inter/files/inter-latin-400-normal.woff" "${outputDir}/share-card/inter-400.woff"`,
      `cp "${inputDir}/node_modules/@fontsource/inter/files/inter-latin-600-normal.woff" "${outputDir}/share-card/inter-600.woff"`,
      `cp "${inputDir}/node_modules/@fontsource/inter/files/inter-latin-ext-400-normal.woff" "${outputDir}/share-card/inter-ext-400.woff"`,
      `cp "${inputDir}/node_modules/@fontsource/inter/files/inter-latin-ext-600-normal.woff" "${outputDir}/share-card/inter-ext-600.woff"`,
    ],
  },
};

/**
 * A CloudFront viewer-request function. With `domain`, any other host (`www.`, the old
 * `*.cloudfront.net` address) gets a permanent redirect to the same path on `https://<domain>`, so
 * there is one address (sign-in cookies and the API's origin check use it). With `spa`, app routes
 * (last path segment without a `.`) are rewritten to /index.html.
 */
export function viewerRequestCode({ domain, spa }: { domain?: string; spa: boolean }): string {
  const redirect = domain
    ? `
  var host = request.headers.host ? request.headers.host.value : '';
  if (host !== ${JSON.stringify(domain)}) {
    var parts = [];
    for (var key in request.querystring) {
      var q = request.querystring[key];
      var values = q.multiValue ? q.multiValue : [q];
      for (var i = 0; i < values.length; i++) parts.push(values[i].value === '' ? key : key + '=' + values[i].value);
    }
    var location = 'https://' + ${JSON.stringify(domain)} + request.uri + (parts.length ? '?' + parts.join('&') : '');
    return { statusCode: 301, statusDescription: 'Moved Permanently', headers: { location: { value: location } } };
  }`
    : '';
  const rewrite = spa
    ? `
  var last = request.uri.split('/').pop();
  if (last.indexOf('.') === -1) request.uri = '/index.html';`
    : '';
  return `function handler(event) {
  var request = event.request;${redirect}${rewrite}
  return request;
}`;
}

/** CircleApp: S3 website + API Lambda + photo bucket behind one CloudFront address. */
export class AppStack extends Stack {
  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);

    const webBucket = new s3.Bucket(this, 'WebBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // Photos and videos (docs/TECH.md decisions 22, 23): private; phones PUT raw uploads to
    // `uploads/` with a presigned link from the API (the signature, not CORS, is the guard), the API
    // stores checked copies at `media/`, which CloudFront serves. Raw uploads left behind expire after 2 days.
    const mediaBucket = new s3.Bucket(this, 'MediaBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: RemovalPolicy.RETAIN,
      cors: [
        {
          allowedMethods: [s3.HttpMethods.PUT],
          allowedOrigins: ['*'],
          allowedHeaders: ['Content-Type'],
          maxAge: 3600,
        },
      ],
      lifecycleRules: [{ id: 'ExpireUnfinishedUploads', prefix: 'uploads/', expiration: Duration.days(2) }],
    });

    const apiLogs = new logs.LogGroup(this, 'ApiLogs', {
      retention: logs.RetentionDays.TWO_WEEKS,
    });

    const api = new nodejs.NodejsFunction(this, 'Api', {
      entry: props.apiEntry ?? path.join(repoRoot, 'apps/api/src/lambda.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      // Completing a video reads the whole upload (up to 40 MB, one Buffer) to check its boxes,
      // then copies it inside S3: well within 512 MB. 30 s (CloudFront's origin timeout) leaves
      // room for a slow S3 read; every other request ends in well under a second.
      memorySize: 512,
      timeout: Duration.seconds(30),
      logGroup: apiLogs,
      // Secrets and URLs come from SSM at cold start, never from the environment. The bucket
      // name isn't secret.
      // The admin page reads the function's own name from AWS_LAMBDA_FUNCTION_NAME (passing it
      // here would be a circular reference) and the distribution id from SSM (see below).
      environment: {
        NODE_ENV: 'production',
        AUTH_MODE: 'off',
        SSM_PARAMETER_PATH: API_PARAMETER_PATH,
        MEDIA_BUCKET: mediaBucket.bucketName,
        STATS_ALARM_PREFIX: ALARM_PREFIX,
        NODE_OPTIONS: '--enable-source-maps',
      },
      bundling: API_BUNDLING,
    });

    const parameterArn = (name: string): string =>
      this.formatArn({
        service: 'ssm',
        resource: 'parameter',
        resourceName: name,
        arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
      });
    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParametersByPath'],
        // The path is requested as `/circle/prod/api/`; IAM matches the ARN exactly, so allow both forms.
        resources: [parameterArn('circle/prod/api'), parameterArn('circle/prod/api/')],
      }),
    );
    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter', 'ssm:GetParameters'],
        resources: [parameterArn('circle/prod/api/*')],
      }),
    );

    // Media: read, write and delete objects in the media bucket only (a CopyObject needs get on the
    // source and put on the target, both here). ListBucket makes a missing
    // object a 404 (not a 403), so "nothing uploaded yet" is told apart from a real error.
    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
        resources: [mediaBucket.arnForObjects('*')],
      }),
    );
    api.addToRolePolicy(
      new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [mediaBucket.bucketArn] }),
    );

    // The admin page's System tab (read-only): Lambda, CloudFront and S3 numbers, Circle's alarm
    // history and the month's AWS cost. These actions have no resource-level permissions
    // (GetMetricData, Cost Explorer) or are asked for every alarm at once (DescribeAlarmHistory
    // without an alarm name), so AWS only accepts "*" for them. They read numbers, never data.
    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          'cloudwatch:GetMetricData',
          'cloudwatch:DescribeAlarmHistory',
          'ce:GetCostAndUsage',
          'ce:GetCostForecast',
        ],
        resources: ['*'],
      }),
    );

    // Public URL; the app rejects requests without CloudFront's secret origin header.
    const apiUrl = api.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.NONE });

    // Resolved by CloudFormation at deploy time, so the value never lands in the template.
    const originSecret = ssm.StringParameter.valueForStringParameter(
      this,
      `${API_PARAMETER_PATH}ORIGIN_VERIFY_SECRET`,
    );

    const apiOriginRequest = new cloudfront.OriginRequestPolicy(this, 'ApiOriginRequest', {
      // Never forward Host: function URLs reject a foreign Host header.
      headerBehavior: cloudfront.OriginRequestHeaderBehavior.allowList(
        'origin',
        'content-type',
        'accept',
        'cloudfront-viewer-address',
      ),
      cookieBehavior: cloudfront.OriginRequestCookieBehavior.all(),
      queryStringBehavior: cloudfront.OriginRequestQueryStringBehavior.all(),
    });

    // One origin for `/api/*` and `/p/*`, with the secret header.
    const apiOrigin = new origins.FunctionUrlOrigin(apiUrl, {
      customHeaders: { 'x-origin-verify': originSecret },
    });

    // Shared links (`/p/<id>` posts, `/s/<kind>/<id>` rides, games, listings, Lost & Found): the API's
    // link-preview pages and cards, cached for at most 5 minutes, so chat apps' crawlers rarely reach
    // the Lambda and a removed item's card goes soon. The key is the path plus only `v` (the card
    // URL's content hash), so a changed card is fetched fresh while other query strings can't bust it.
    const sharePreviewCache = new cloudfront.CachePolicy(this, 'SharePreviewCache', {
      minTtl: Duration.seconds(0),
      defaultTtl: Duration.seconds(300),
      maxTtl: Duration.seconds(300),
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.allowList('v'),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
    });

    const domain = props.domain;
    // `/p/*` and `/s/*` share links already sent with the old address redirect too.
    const shareLinkFunctions: { functionAssociations?: cloudfront.FunctionAssociation[] } = domain
      ? {
          functionAssociations: [
            {
              eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
              function: new cloudfront.Function(this, 'CanonicalHost', {
                code: cloudfront.FunctionCode.fromInline(viewerRequestCode({ domain: domain.name, spa: false })),
                runtime: cloudfront.FunctionRuntime.JS_2_0,
              }),
            },
          ],
        }
      : {};

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      ...(domain
        ? {
            domainNames: [domain.name, `www.${domain.name}`],
            certificate: acm.Certificate.fromCertificateArn(this, 'SiteCertificate', domain.certificateArn),
          }
        : {}),
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      // No distribution-wide error responses: they would rewrite API 404s too.
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(webBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        functionAssociations: [
          {
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
            function: new cloudfront.Function(this, 'SpaRewrite', {
              code: cloudfront.FunctionCode.fromInline(viewerRequestCode({ domain: domain?.name, spa: true })),
              runtime: cloudfront.FunctionRuntime.JS_2_0,
            }),
          },
        ],
      },
      additionalBehaviors: {
        '/api/*': {
          origin: apiOrigin,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: apiOriginRequest,
        },
        // Public link-preview pages; no SPA rewrite here (the API serves them, then redirects people into the app).
        '/p/*': {
          origin: apiOrigin,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
          cachePolicy: sharePreviewCache,
          originRequestPolicy: apiOriginRequest,
          ...shareLinkFunctions,
        },
        // Shared rides, games, listings and Lost & Found (`/s/<kind>/<id>`, decision 43): same as /p/*.
        '/s/*': {
          origin: apiOrigin,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
          cachePolicy: sharePreviewCache,
          originRequestPolicy: apiOriginRequest,
          ...shareLinkFunctions,
        },
        // Checked copies only (`media/<id>.jpg`, `media/<id>.mp4`); raw `uploads/` are never served.
        // CloudFront answers byte-range requests from S3 itself (and caches the parts), so a
        // `<video>` can seek: no extension filter, function or header policy may get in the way.
        '/media/*': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(mediaBucket),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        },
      },
    });

    if (props.webDistDir) {
      new s3deploy.BucketDeployment(this, 'WebDeployment', {
        sources: [s3deploy.Source.asset(props.webDistDir)],
        destinationBucket: webBucket,
        distribution,
        distributionPaths: ['/*'],
      });
    }

    const siteUrl = `https://${domain ? domain.name : distribution.distributionDomainName}`;

    if (domain) {
      // DNS (decision 46): the domain and www point at CloudFront, IPv4 and IPv6 (alias lookups are free).
      const zone = route53.HostedZone.fromHostedZoneAttributes(this, 'SiteZone', {
        hostedZoneId: domain.hostedZoneId,
        zoneName: domain.name,
      });
      const target = route53.RecordTarget.fromAlias(new route53Targets.CloudFrontTarget(distribution));
      for (const [id, recordName] of [['Apex', undefined], ['Www', 'www']] as const) {
        new route53.ARecord(this, `Site${id}A`, { zone, recordName, target });
        new route53.AaaaRecord(this, `Site${id}Aaaa`, { zone, recordName, target });
      }
    }

    // Read by the Lambda at cold start; an env var would make Lambda and Distribution depend on each other.
    new ssm.StringParameter(this, 'PublicOrigin', {
      parameterName: `${API_PARAMETER_PATH}PUBLIC_ORIGIN`,
      stringValue: siteUrl,
    });
    // Same reason: the admin page's CloudFront numbers need the distribution id.
    new ssm.StringParameter(this, 'StatsDistributionId', {
      parameterName: `${API_PARAMETER_PATH}STATS_DISTRIBUTION_ID`,
      stringValue: distribution.distributionId,
    });

    // Alerts (decision 29): one topic; the owners subscribe their emails once from the CLI, so no
    // address is ever in the repo.
    const alerts = new sns.Topic(this, 'Alerts', { topicName: 'circle-alerts', displayName: 'Circle alerts' });
    const notify = new cwActions.SnsAction(alerts);

    // Site errors: 10 or more failed API invocations in 5 minutes.
    new cloudwatch.Alarm(this, 'ApiErrorsAlarm', {
      alarmName: `${ALARM_PREFIX}api-errors`,
      alarmDescription: 'Circle API: 10 or more errors in 5 minutes.',
      metric: api.metricErrors({ period: Duration.minutes(5), statistic: cloudwatch.Stats.SUM }),
      threshold: 10,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    }).addAlarmAction(notify);
    // No CloudFront 5xx-rate alarm: CloudFront's metrics exist only in us-east-1 and an alarm must
    // live in its metric's region, while this stack is in ap-south-1. The health check below
    // covers "the site doesn't answer" through CloudFront instead.

    // Site down: every 5 minutes a small Lambda GETs /api/health through CloudFront and publishes
    // Circle/Health Up (1 or 0). Two bad checks in a row, or no checks at all, raise the alarm.
    const healthCheck = new nodejs.NodejsFunction(this, 'HealthCheck', {
      entry: props.healthCheckEntry ?? path.join(repoRoot, 'apps/api/src/jobs/healthCheck.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 128,
      timeout: Duration.seconds(20),
      logGroup: new logs.LogGroup(this, 'HealthCheckLogs', { retention: logs.RetentionDays.TWO_WEEKS }),
      environment: { HEALTH_URL: `${siteUrl}/api/health`, NODE_OPTIONS: '--enable-source-maps' },
      bundling: BUNDLING,
    });
    healthCheck.addToRolePolicy(
      new iam.PolicyStatement({
        // PutMetricData has no resource-level permissions ("*" only); the condition limits it to
        // the health namespace.
        actions: ['cloudwatch:PutMetricData'],
        resources: ['*'],
        conditions: { StringEquals: { 'cloudwatch:namespace': HEALTH_NAMESPACE } },
      }),
    );
    // Chats erase themselves once their ride, game, listing or item is over long enough (decision 45):
    // every hour the API function runs the clean-up with its own services (lambda.ts `chat-cleanup`).
    new events.Rule(this, 'ChatCleanupSchedule', {
      schedule: events.Schedule.rate(Duration.hours(1)),
      targets: [new targets.LambdaFunction(api, { event: events.RuleTargetInput.fromObject({ job: 'chat-cleanup' }) })],
    });
    new events.Rule(this, 'HealthCheckSchedule', {
      schedule: events.Schedule.rate(Duration.minutes(5)),
      targets: [new targets.LambdaFunction(healthCheck)],
    });
    new cloudwatch.Alarm(this, 'SiteDownAlarm', {
      alarmName: `${ALARM_PREFIX}site-down`,
      alarmDescription: 'Circle does not answer /api/health through CloudFront.',
      metric: new cloudwatch.Metric({
        namespace: HEALTH_NAMESPACE,
        metricName: HEALTH_METRIC,
        statistic: cloudwatch.Stats.MINIMUM,
        period: Duration.minutes(5),
      }),
      threshold: 1,
      evaluationPeriods: 2,
      datapointsToAlarm: 2,
      comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.BREACHING,
    }).addAlarmAction(notify);

    // Daily report at 09:00 IST (03:30 UTC): yesterday's counts, account milestones and the
    // database 80% check, to the alerts topic. Reads only the identity database URL.
    const identityUrlParameter = `${API_PARAMETER_PATH}IDENTITY_DATABASE_URL`;
    const dailyReport = new nodejs.NodejsFunction(this, 'DailyReport', {
      entry: props.dailyReportEntry ?? path.join(repoRoot, 'apps/api/src/jobs/dailyReport.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(60),
      logGroup: new logs.LogGroup(this, 'DailyReportLogs', { retention: logs.RetentionDays.TWO_WEEKS }),
      environment: {
        TOPIC_ARN: alerts.topicArn,
        API_FUNCTION_NAME: api.functionName,
        IDENTITY_DATABASE_URL_PARAMETER: identityUrlParameter,
        MILESTONE_PARAMETER,
        NODE_OPTIONS: '--enable-source-maps',
      },
      bundling: BUNDLING,
    });
    dailyReport.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [parameterArn(identityUrlParameter.slice(1)), parameterArn(MILESTONE_PARAMETER.slice(1))],
      }),
    );
    dailyReport.addToRolePolicy(
      new iam.PolicyStatement({ actions: ['ssm:PutParameter'], resources: [parameterArn(MILESTONE_PARAMETER.slice(1))] }),
    );
    // Yesterday's API errors and the month's cost: no resource-level permissions, "*" only.
    dailyReport.addToRolePolicy(
      new iam.PolicyStatement({ actions: ['cloudwatch:GetMetricData', 'ce:GetCostAndUsage'], resources: ['*'] }),
    );
    alerts.grantPublish(dailyReport);
    new events.Rule(this, 'DailyReportSchedule', {
      schedule: events.Schedule.cron({ minute: '30', hour: '3' }),
      targets: [new targets.LambdaFunction(dailyReport)],
    });

    new CfnOutput(this, 'SiteUrl', { value: siteUrl });
    new CfnOutput(this, 'ApiFunctionName', { value: api.functionName });
    new CfnOutput(this, 'WebBucketName', { value: webBucket.bucketName });
    new CfnOutput(this, 'MediaBucketName', { value: mediaBucket.bucketName });
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
    new CfnOutput(this, 'AlertsTopicArn', { value: alerts.topicArn });
  }
}
