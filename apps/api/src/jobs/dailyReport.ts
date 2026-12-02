import { CloudWatchClient } from '@aws-sdk/client-cloudwatch';
import { CostExplorerClient } from '@aws-sdk/client-cost-explorer';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { GetParameterCommand, ParameterNotFound, PutParameterCommand, SSMClient } from '@aws-sdk/client-ssm';
import { ACCOUNT_MILESTONES, USD_TO_INR } from '@circle/shared';
import { addDays, campusDay, campusDayStart } from '../campusTime';
import { systemClock, type Clock } from '../clock';
import { createPool } from '../db/pool';
import { createPeopleReport, createPgPeopleRepository, type PeopleReport } from '../modules/accounts';
import { createPgAdminRepository, DATABASE_LIMIT_BYTES, readCost, readLambdaHealth, type CostSnapshot } from '../modules/admin';
import { createPgStatsRepository, type StatsReader } from '../modules/stats';

/** Database size that triggers the warning: 80% of Supabase's free 500 MB. */
export const DATABASE_WARN_RATIO = 0.8;

export interface DailyReportDeps {
  stats: Pick<StatsReader, 'totals'>;
  people: Pick<PeopleReport, 'signedUp' | 'activeCount'>;
  databaseBytes(): Promise<number>;
  /** API Lambda errors in [from, to); null when CloudWatch can't be read. */
  lambdaErrors(from: Date, to: Date): Promise<number | null>;
  cost(): Promise<CostSnapshot>;
  /** The last account milestone already announced (0 = none), so none is sent twice. */
  milestones: { last(): Promise<number>; save(milestone: number): Promise<void> };
  publish(subject: string, message: string): Promise<void>;
  now: Clock;
}

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;
const usd = (v: number | null) => (v === null ? 'unknown' : `${v.toFixed(2)} USD (about ₹${Math.round(v * USD_TO_INR)})`);

/**
 * The 9:00 IST job (docs/TECH.md decision 29): yesterday's summary, the account milestone check
 * and the database 80% check, each published to the `circle-alerts` topic (email to the owners).
 * Same privacy rules as the admin page: counts only, never names, ids or anything anyone wrote.
 * Returns the subjects it sent.
 */
export async function runDailyReport(deps: DailyReportDeps): Promise<string[]> {
  const now = deps.now();
  const today = campusDay(now);
  const yesterday = addDays(today, -1);
  const from = campusDayStart(yesterday);
  const to = campusDayStart(today);

  const [totals, active, accounts, errors, cost, databaseBytes, lastMilestone] = await Promise.all([
    deps.stats.totals(from, to),
    deps.people.activeCount(yesterday, yesterday),
    deps.people.signedUp(),
    deps.lambdaErrors(from, to),
    deps.cost(),
    deps.databaseBytes(),
    deps.milestones.last(),
  ]);
  const n = (metric: string) => totals.get(metric) ?? 0;
  const sent: string[] = [];
  const send = async (subject: string, lines: string[]) => {
    await deps.publish(subject, lines.join('\n'));
    sent.push(subject);
  };

  await send(`Circle daily summary for ${yesterday}`, [
    `Yesterday (${yesterday}, IST):`,
    `- Sign-ups: ${n('account.created')}`,
    `- Active users: ${active}`,
    `- Posts: ${n('post.created')}`,
    `- Replies: ${n('reply.created')}`,
    `- Server errors: ${errors ?? 'unknown'}`,
    '',
    `Accounts in total: ${accounts}`,
    `AWS cost this month so far: ${usd(cost.monthUsd)}`,
    `Database: ${mb(databaseBytes)} of ${mb(DATABASE_LIMIT_BYTES)}`,
  ]);

  const reached = ACCOUNT_MILESTONES.filter((m) => m <= accounts).at(-1) ?? 0;
  if (reached > lastMilestone) {
    await send(`Circle reached ${reached.toLocaleString('en-IN')} accounts`, [
      `Circle now has ${accounts} accounts (milestone: ${reached.toLocaleString('en-IN')}).`,
    ]);
    await deps.milestones.save(reached);
  }

  if (databaseBytes >= DATABASE_LIMIT_BYTES * DATABASE_WARN_RATIO) {
    await send('Circle database over 80% full', [
      `The database uses ${mb(databaseBytes)} of the ${mb(DATABASE_LIMIT_BYTES)} free plan (${Math.round((databaseBytes / DATABASE_LIMIT_BYTES) * 100)}%).`,
    ]);
  }
  return sent;
}

/** Reads one SSM parameter, or undefined if it doesn't exist. */
async function readParameter(ssm: SSMClient, name: string, decrypt: boolean): Promise<string | undefined> {
  try {
    const res = await ssm.send(new GetParameterCommand({ Name: name, WithDecryption: decrypt }));
    return res.Parameter?.Value;
  } catch (err) {
    if (err instanceof ParameterNotFound) return undefined;
    throw err;
  }
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set.`);
  return value;
}

/**
 * EventBridge `cron(30 3 * * ? *)` (09:00 IST) → this Lambda. Settings from the stack:
 * `TOPIC_ARN`, `API_FUNCTION_NAME`, `IDENTITY_DATABASE_URL_PARAMETER` (SecureString, the only
 * secret it reads: stats and people figures are both readable by circle_identity) and
 * `MILESTONE_PARAMETER` (where the last milestone sent is kept).
 */
export const handler = async (): Promise<{ sent: string[] }> => {
  const ssm = new SSMClient({});
  const dbParameter = required('IDENTITY_DATABASE_URL_PARAMETER');
  const milestoneParameter = required('MILESTONE_PARAMETER');
  const url = await readParameter(ssm, dbParameter, true);
  if (!url) throw new Error('The identity database URL parameter is missing.');
  const pool = createPool(url, 1);
  const cw = new CloudWatchClient({});
  const ce = new CostExplorerClient({ region: 'us-east-1' });
  const sns = new SNSClient({});
  const topicArn = required('TOPIC_ARN');
  const functionName = required('API_FUNCTION_NAME');
  try {
    const sent = await runDailyReport({
      stats: createPgStatsRepository(pool),
      people: createPeopleReport({ repo: createPgPeopleRepository(pool), now: systemClock }),
      databaseBytes: () => createPgAdminRepository(pool).databaseBytes(),
      lambdaErrors: async (from, to) => {
        try {
          return (await readLambdaHealth(cw, functionName, from, to)).errors24h;
        } catch {
          return null;
        }
      },
      cost: async () => {
        try {
          // Month to date only: the job has no Cost Explorer forecast permission.
          return await readCost(ce, systemClock(), { forecast: false });
        } catch {
          return { monthUsd: null, forecastUsd: null };
        }
      },
      milestones: {
        last: async () => Number((await readParameter(ssm, milestoneParameter, false)) ?? 0) || 0,
        save: async (m) => {
          await ssm.send(new PutParameterCommand({ Name: milestoneParameter, Value: String(m), Type: 'String', Overwrite: true }));
        },
      },
      publish: async (subject, message) => {
        await sns.send(new PublishCommand({ TopicArn: topicArn, Subject: subject, Message: message }));
      },
      now: systemClock,
    });
    return { sent };
  } finally {
    await pool.end();
  }
};
