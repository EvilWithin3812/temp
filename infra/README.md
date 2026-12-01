# Infrastructure (AWS CDK)

Everything Bennett Circle runs on in AWS, as code. Region `ap-south-1` (Mumbai). Design:
`docs/TECH.md` → Hosting.

| Stack | What | Deployed by |
|---|---|---|
| `CircleSetup` (`lib/setupStack.ts`) | GitHub OIDC provider, the `circle-github-deploy` role (only `main` of `evilwithin3812/temp` can assume it), monthly cost budget | **Once, by hand, by Ansh** |
| `CircleApp` (`lib/appStack.ts`) | Private S3 web bucket, API Lambda (Node 22, arm64) with a function URL, one CloudFront distribution (`/` → S3, `/api/*` → Lambda), `PUBLIC_ORIGIN` SSM parameter | **GitHub Actions only**, after a merge to `main` |

Deploys never run from a Claude session or a laptop (except the one-time `CircleSetup`).

## Commands (from the repo root)

```bash
npm test -w @circle/infra        # assertions on the synthesised templates (no AWS access)
npm run typecheck -w @circle/infra
cd infra && npx cdk synth --quiet  # build templates into infra/cdk.out (no AWS access needed)
```

`CircleApp` uploads `apps/web/dist` only if it exists, so run `npm run build` first when deploying.

## One-time setup (Ansh)

```bash
cd infra
npx cdk bootstrap aws://<account-id>/ap-south-1
npx cdk deploy CircleSetup -c budgetEmail=<email>   # optional: -c budgetUsd=<usd>, default 6
```

Without `budgetEmail` no budget is created (synth prints a warning). AWS budgets are in USD;
6 USD is about ₹500.

Then set the repo variable `AWS_DEPLOY_ROLE_ARN` to the `DeployRoleArn` output, so
`.github/workflows/deploy.yml` deploys after each merge to `main` (until then its deploy job is
skipped): `gh variable set AWS_DEPLOY_ROLE_ARN --repo evilwithin3812/temp --body <arn>`.

## SSM parameters (create before the first `CircleApp` deploy)

The API reads everything under `/circle/prod/api/` at cold start. Nothing secret is in the
repo, the templates or the Lambda environment.

**Supabase (the three database URLs):** copy the `postgres` password, then run
`infra/scripts/setup-supabase.sh <project-ref> <pooler-host>` (both on Supabase → Connect →
Session pooler; ours: `nqpvfkagkdgxkccnutdh`, `aws-1-ap-south-1.pooler.supabase.com`). It reads
the password from the clipboard and clears it, creates `circle_identity` / `circle_content` with
random passwords (sent as SCRAM hashes), saves the URLs below with `sslmode=no-verify`
(encrypted; Supabase's CA isn't public) and checks both roles sign in. Safe to re-run.

The rest by hand, so values stay out of your shell history, each pasted at a hidden prompt:

```bash
put() { read -rs "v?$2 value: "; echo; aws ssm put-parameter --region ap-south-1 --overwrite --type "$1" --name "$2" --value "$v"; unset v; }

put SecureString /circle/prod/api/IDENTITY_DATABASE_URL   # Supabase transaction pooler (port 6543), user circle_identity.<project-ref>
put SecureString /circle/prod/api/CONTENT_DATABASE_URL    # same, user circle_content.<project-ref>
put SecureString /circle/prod/api/REDIS_URL               # Upstash, rediss://…
put SecureString /circle/prod/api/MICROSOFT_CLIENT_ID
put SecureString /circle/prod/api/MICROSOFT_CLIENT_SECRET
# Owner connection, read only by the deploy role for migrations (never by the API).
# Supabase session pooler (port 5432): migrations take a session-level advisory lock.
put SecureString /circle/prod/deploy/DATABASE_URL
```

(`read -rs "v?…"` is zsh; in bash use `read -rsp "$2 value: " v`.)

The CloudFront secret must be type `String`: CloudFormation resolves it into CloudFront's origin
header at deploy time, and that can't read a SecureString. Generate it without ever printing it:

```bash
aws ssm put-parameter --region ap-south-1 --type String --name /circle/prod/api/ORIGIN_VERIFY_SECRET --value "$(openssl rand -hex 32)"
```

`/circle/prod/api/PUBLIC_ORIGIN` is created by `CircleApp` itself (the CloudFront address).
After changing a parameter, the API sees it on its next cold start (or redeploy).

## After the first deploy

- Add `<SiteUrl>/api/auth/microsoft/callback` as a redirect URI in the Microsoft app registration.
