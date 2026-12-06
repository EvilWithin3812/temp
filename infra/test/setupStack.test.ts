import { describe, expect, it } from 'vitest';
import { App } from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import { SetupStack } from '../lib/setupStack';

function build(budgetEmail: string | undefined): SetupStack {
  return new SetupStack(new App(), 'Setup', {
    env: { region: 'ap-south-1' },
    githubRepo: 'circle-college@363984525/Cirxle@1476559458',
    budgetEmail,
    budgetUsd: 6,
  });
}

describe('SetupStack', () => {
  it('lets only main of the repo assume the deploy role', () => {
    const template = Template.fromStack(build(undefined));
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'circle-github-deploy',
      MaxSessionDuration: 3600,
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': 'repo:circle-college@363984525/Cirxle@1476559458:ref:refs/heads/main',
              },
            },
          }),
        ],
      },
    });
  });

  it('limits the deploy role to CDK roles and the migration DATABASE_URL', () => {
    const template = Template.fromStack(build(undefined));
    const policies = Object.values(template.findResources('AWS::IAM::Policy'));
    expect(policies).toHaveLength(1);
    const statements = JSON.stringify(policies[0]);
    expect(statements).toContain('sts:AssumeRole');
    expect(statements).toContain(':role/cdk-hnb659fds-*-');
    expect(statements).toContain(':parameter/circle/prod/deploy/DATABASE_URL');
    expect(statements).not.toMatch(/"Resource":"\*"/);
  });

  it('creates the budget only with an email', () => {
    const template = Template.fromStack(build('owner@example.com'));
    template.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: { BudgetType: 'COST', TimeUnit: 'MONTHLY', BudgetLimit: { Amount: 6, Unit: 'USD' } },
      NotificationsWithSubscribers: [
        Match.objectLike({
          Notification: Match.objectLike({ NotificationType: 'ACTUAL', Threshold: 80 }),
          Subscribers: [{ SubscriptionType: 'EMAIL', Address: 'owner@example.com' }],
        }),
        Match.objectLike({
          Notification: Match.objectLike({ NotificationType: 'FORECASTED', Threshold: 100 }),
        }),
      ],
    });
  });

  it('warns and skips the budget without an email', () => {
    const stack = build(undefined);
    Template.fromStack(stack).resourceCountIs('AWS::Budgets::Budget', 0);
    Annotations.fromStack(stack).hasWarning('*', Match.stringLikeRegexp('budgetEmail'));
  });
});
