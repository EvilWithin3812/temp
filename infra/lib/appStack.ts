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

/** CircleApp: S3 website + API Lambda behind one CloudFront address. */
export class AppStack extends Stack {
  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);

    const webBucket = new s3.Bucket(this, 'WebBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const apiLogs = new logs.LogGroup(this, 'ApiLogs', {
      retention: logs.RetentionDays.TWO_WEEKS,
    });

    const api = new nodejs.NodejsFunction(this, 'Api', {
      entry: props.apiEntry ?? path.join(repoRoot, 'apps/api/src/lambda.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.seconds(15),
      logGroup: apiLogs,
      // Secrets and URLs come from SSM at cold start, never from the environment.
      environment: {
        NODE_ENV: 'production',
        AUTH_MODE: 'off',
        SSM_PARAMETER_PATH: API_PARAMETER_PATH,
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
        resources: [parameterArn('circle/prod/api')],
      }),
    );
    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter', 'ssm:GetParameters'],
        resources: [parameterArn('circle/prod/api/*')],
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
          origin: new origins.FunctionUrlOrigin(apiUrl, {
            customHeaders: { 'x-origin-verify': originSecret },
          }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: apiOriginRequest,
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
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
  }
}
