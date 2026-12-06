import type { Construct } from 'constructs';
import {
  Annotations,
  ArnFormat,
  Aws,
  CfnOutput,
  Duration,
  Stack,
  type StackProps,
  aws_budgets as budgets,
  aws_iam as iam,
} from 'aws-cdk-lib';

const GITHUB_OIDC = 'token.actions.githubusercontent.com';

export interface SetupStackProps extends StackProps {
  /**
   * The repo exactly as GitHub writes it in the OIDC `sub` claim; its `main` branch may deploy.
   * Our repo uses GitHub's immutable subject (`owner@ownerId/repo@repoId`, original case), so this
   * keeps matching if the owner or repo is renamed (moving the repo to another owner changes it). Check it with
   * `gh api repos/<owner>/<repo>/actions/oidc/customization/sub` (`sub_claim_prefix`).
   */
  readonly githubRepo: string;
  /** Who gets cost alerts. No budget is created without it. */
  readonly budgetEmail: string | undefined;
  /** Monthly budget in USD. */
  readonly budgetUsd: number;
}

/** CircleSetup: one-time account setup (GitHub deploy role, cost alarm). Deployed by hand. */
export class SetupStack extends Stack {
  constructor(scope: Construct, id: string, props: SetupStackProps) {
    super(scope, id, props);

    const github = new iam.OidcProviderNative(this, 'GithubOidc', {
      url: `https://${GITHUB_OIDC}`,
      clientIds: ['sts.amazonaws.com'],
    });

    const deployRole = new iam.Role(this, 'DeployRole', {
      roleName: 'circle-github-deploy',
      maxSessionDuration: Duration.hours(1),
      // Only pushes to main of this exact repo, no wildcards.
      assumedBy: new iam.WebIdentityPrincipal(github.oidcProviderArn, {
        StringEquals: {
          [`${GITHUB_OIDC}:aud`]: 'sts.amazonaws.com',
          [`${GITHUB_OIDC}:sub`]: `repo:${props.githubRepo}:ref:refs/heads/main`,
        },
      }),
    });

    // The deploy itself runs through the CDK bootstrap roles.
    deployRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [
          `arn:${Aws.PARTITION}:iam::${Aws.ACCOUNT_ID}:role/cdk-hnb659fds-*-${Aws.ACCOUNT_ID}-ap-south-1`,
        ],
      }),
    );
    // For running migrations before the deploy.
    deployRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [
          this.formatArn({
            service: 'ssm',
            resource: 'parameter',
            resourceName: 'circle/prod/deploy/DATABASE_URL',
            arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
          }),
        ],
      }),
    );

    if (props.budgetEmail) {
      const subscribers = [{ subscriptionType: 'EMAIL', address: props.budgetEmail }];
      new budgets.CfnBudget(this, 'MonthlyBudget', {
        budget: {
          budgetType: 'COST',
          timeUnit: 'MONTHLY',
          budgetLimit: { amount: props.budgetUsd, unit: 'USD' },
        },
        notificationsWithSubscribers: [
          {
            notification: {
              notificationType: 'ACTUAL',
              comparisonOperator: 'GREATER_THAN',
              threshold: 80,
              thresholdType: 'PERCENTAGE',
            },
            subscribers,
          },
          {
            notification: {
              notificationType: 'FORECASTED',
              comparisonOperator: 'GREATER_THAN',
              threshold: 100,
              thresholdType: 'PERCENTAGE',
            },
            subscribers,
          },
        ],
      });
    } else {
      Annotations.of(this).addWarning(
        'No cost budget: pass -c budgetEmail=<email> to create the monthly budget alert.',
      );
    }

    new CfnOutput(this, 'DeployRoleArn', { value: deployRole.roleArn });
  }
}
