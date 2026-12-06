import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { App } from 'aws-cdk-lib';
import { AppStack } from '../lib/appStack';
import { SetupStack } from '../lib/setupStack';

const app = new App();
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'ap-south-1' };

const budgetEmail: unknown = app.node.tryGetContext('budgetEmail');
const budgetUsd: unknown = app.node.tryGetContext('budgetUsd');

new SetupStack(app, 'CircleSetup', {
  env,
  // GitHub's immutable OIDC subject for circle-college/Cirxle (see SetupStackProps.githubRepo). It
  // changed when the repo moved into the org (the owner id is part of it); renames alone keep it.
  githubRepo: 'circle-college@363984525/Cirxle@1476559458',
  budgetEmail: typeof budgetEmail === 'string' && budgetEmail ? budgetEmail : undefined,
  // Context from the CLI (-c budgetUsd=10) arrives as a string.
  budgetUsd: budgetUsd === undefined ? 6 : Number(budgetUsd),
});

const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../apps/web/dist');

new AppStack(app, 'CircleApp', {
  env,
  webDistDir: fs.existsSync(webDist) ? webDist : null,
  // decision 46: registered at GoDaddy; Route 53 zone and us-east-1 certificate made once by hand.
  domain: {
    name: 'cirxle.in',
    certificateArn: 'arn:aws:acm:us-east-1:282027772803:certificate/e06cd4f9-b32b-4006-89ae-8edc5a81e583',
    hostedZoneId: 'Z03934001MFODMBR25BT6',
  },
});
