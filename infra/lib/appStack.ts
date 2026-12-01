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
  aws_cloudfront as cloudfront,
  aws_cloudfront_origins as origins,
  aws_iam as iam,
  aws_lambda as lambda,
  aws_lambda_nodejs as nodejs,
  aws_logs as logs,
  aws_s3 as s3,
  aws_s3_deployment as s3deploy,
  aws_ssm as ssm,
} from 'aws-cdk-lib';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** SSM path the API reads its config and secrets from at cold start. */
export const API_PARAMETER_PATH = '/circle/prod/api/';

export interface AppStackProps extends StackProps {
  /** Built web app (`apps/web/dist`), or null to skip uploading it. */
  readonly webDistDir: string | null;
  /** Lambda entry file. Defaults to `apps/api/src/lambda.ts`; tests point it at a fixture. */
  readonly apiEntry?: string;
}

/** Rewrites SPA routes (last path segment without a `.`) to /index.html. */
const SPA_REWRITE = `function handler(event) {
  var request = event.request;
  var last = request.uri.split('/').pop();
  if (last.indexOf('.') === -1) request.uri = '/index.html';
  return request;
}`;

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
      environment: {
        NODE_ENV: 'production',
        AUTH_MODE: 'off',
        SSM_PARAMETER_PATH: API_PARAMETER_PATH,
        MEDIA_BUCKET: mediaBucket.bucketName,
        NODE_OPTIONS: '--enable-source-maps',
      },
      bundling: {
        format: nodejs.OutputFormat.ESM,
        target: 'node22',
        minify: true,
        sourceMap: true,
        mainFields: ['module', 'main'],
        externalModules: ['@aws-sdk/*', 'pg-native'],
        // CommonJS dependencies inside an ESM bundle still call require().
        banner:
          "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
      },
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

    // Shared post links (`/p/<id>`): the API's link-preview page, cached by path only for at most
    // 5 minutes, so chat apps' crawlers rarely reach the Lambda and a removed post's card goes soon.
    const sharePreviewCache = new cloudfront.CachePolicy(this, 'SharePreviewCache', {
      minTtl: Duration.seconds(0),
      defaultTtl: Duration.seconds(300),
      maxTtl: Duration.seconds(300),
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
    });

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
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
              code: cloudfront.FunctionCode.fromInline(SPA_REWRITE),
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

    const siteUrl = `https://${distribution.distributionDomainName}`;

    // Read by the Lambda at cold start; an env var would make Lambda and Distribution depend on each other.
    new ssm.StringParameter(this, 'PublicOrigin', {
      parameterName: `${API_PARAMETER_PATH}PUBLIC_ORIGIN`,
      stringValue: siteUrl,
    });

    new CfnOutput(this, 'SiteUrl', { value: siteUrl });
    new CfnOutput(this, 'ApiFunctionName', { value: api.functionName });
    new CfnOutput(this, 'WebBucketName', { value: webBucket.bucketName });
    new CfnOutput(this, 'MediaBucketName', { value: mediaBucket.bucketName });
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
  }
}
