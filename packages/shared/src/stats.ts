import { z } from 'zod';
import { accountKind } from './me';
import { flairId } from './feed';

/**
 * The private admin page (`/admin`) and its activity counters. Decisions: docs/TECH.md decision 29.
 *
 * Privacy rules (non-negotiable, enforced by tests):
 * - Counters are +1 per event per hour with NO person columns: never who did what.
 * - A counter can only be split by flair (feed content), never by course, year, batch or kind.
 * - People details (kind, course, batch) only appear in people counts and the accounts list.
 * - "Last seen" is a date, never a time.
 *
 * To add a metric for a new feature: add one entry below, then call `stats.count('<name>')` where
 * it happens. The admin page shows it automatically in its section.
 */

export const STAT_SECTIONS = ['people', 'feed', 'explore', 'dms', 'usage'] as const;
export type StatSection = (typeof STAT_SECTIONS)[number];

interface MetricDef {
  label: string;
  section: StatSection;
  /** Feed content counters may be split by flair; nothing else may be split at all. */
  byFlair?: true;
}

export const STAT_METRICS = {
  'account.created': { label: 'Sign-ups', section: 'people' },

  'post.created': { label: 'Posts', section: 'feed', byFlair: true },
  'post.created.anonymous': { label: 'Anonymous posts', section: 'feed' },
  'reply.created': { label: 'Replies', section: 'feed' },
  'post.upvoted': { label: 'Post upvotes', section: 'feed' },
  'reply.upvoted': { label: 'Reply upvotes', section: 'feed' },
  'post.saved': { label: 'Saves', section: 'feed' },
  'poll.created': { label: 'Polls', section: 'feed' },
  'poll.voted': { label: 'Poll votes', section: 'feed' },
  'media.photo': { label: 'Photos posted', section: 'feed' },
  'media.video': { label: 'Videos posted', section: 'feed' },
  'share.opened': { label: 'Share links opened', section: 'feed' },

  'ride.created': { label: 'Rides', section: 'explore' },
  'ride.seat_filled': { label: 'Seats filled', section: 'explore' },
  'ride.full': { label: 'Rides filled up', section: 'explore' },
  'listing.created': { label: 'Listings', section: 'explore' },
  'listing.sold': { label: 'Items sold', section: 'explore' },
  'match.created': { label: 'Games', section: 'explore' },
  'match.joined': { label: 'Players joined', section: 'explore' },
  'match.left': { label: 'Players left a game', section: 'explore' },
  'match.removed': { label: 'Players removed', section: 'explore' },
  'lost.created': { label: 'Lost & Found posts', section: 'explore' },
  'lost.resolved': { label: 'Returned to owner', section: 'explore' },

  'dm.message': { label: 'DM messages', section: 'dms' },

  'open.feed': { label: 'Feed', section: 'usage' },
  'open.rides': { label: 'Rides', section: 'usage' },
  'open.sell': { label: 'Buy & Sell', section: 'usage' },
  'open.sports': { label: 'Sports', section: 'usage' },
  'open.lost': { label: 'Lost & Found', section: 'usage' },
  'open.dms': { label: 'DMs', section: 'usage' },
} as const satisfies Record<string, MetricDef>;

export type StatMetric = keyof typeof STAT_METRICS;
export const statMetric = z.enum(Object.keys(STAT_METRICS) as [StatMetric, ...StatMetric[]]);

export const ADMIN_RANGES = ['today', '7d', '30d', '6m', 'all'] as const;
export const adminRange = z.enum(ADMIN_RANGES);
export type AdminRange = z.infer<typeof adminRange>;

/** Time zone for every day, hour and "today" on the admin page. */
export const STATS_TIME_ZONE = 'Asia/Kolkata';
/** Account milestones that send an alert email. */
export const ACCOUNT_MILESTONES = [100, 250, 500, 1000, 2500, 5000, 10000] as const;

/** A number in the selected range, and the same-length range before it (for ▲/▼). */
const figure = z.object({ value: z.number(), previous: z.number().nullable() });
export type Figure = z.infer<typeof figure>;

/** GET /api/admin/overview?range= */
export const adminOverview = z.object({
  range: adminRange,
  accounts: figure,
  newAccounts: figure,
  activeUsers: figure,
  posts: figure,
  /** Server errors in the last 24 h (CloudWatch); null when AWS can't be read. */
  errors24h: z.number().nullable(),
  databaseBytes: z.number(),
  databaseLimitBytes: z.number(),
  mediaBytes: z.number().nullable(),
  /** AWS cost so far this month and the month-end forecast, in USD (AWS bills in USD). */
  costUsd: z.number().nullable(),
  costForecastUsd: z.number().nullable(),
  /** One point per day (or per hour for `today`), oldest first. `at` is ISO. */
  series: z.array(z.object({ at: z.string(), signups: z.number(), active: z.number() })),
});
export type AdminOverview = z.infer<typeof adminOverview>;

/** One row of the accounts list. Only identity fields: never anything about what they posted. */
export const adminUser = z.object({
  name: z.string(),
  enrollment: z.string().nullable(),
  kind: accountKind,
  course: z.string().nullable(),
  year: z.number().nullable(),
  status: z.string(),
  /** Dates (YYYY-MM-DD, IST), never times. */
  joinedOn: z.string(),
  lastSeenOn: z.string().nullable(),
});
export type AdminUser = z.infer<typeof adminUser>;

export const adminPeopleQuery = z.object({
  q: z.string().trim().max(60).optional(),
  kind: accountKind.optional(),
  course: z.string().max(60).optional(),
  batch: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});
export type AdminPeopleQuery = z.infer<typeof adminPeopleQuery>;

/** GET /api/admin/people?q=&kind=&course=&batch=&cursor= */
export const adminPeople = z.object({
  counts: z.object({
    total: z.number(),
    byKind: z.array(z.object({ kind: accountKind, n: z.number() })),
    byCourse: z.array(z.object({ course: z.string(), n: z.number() })),
    byBatch: z.array(z.object({ batch: z.number(), n: z.number() })),
  }),
  /** Of the accounts created 7–14 days ago, how many were active in the last 7 days. */
  returning: z.object({ cohort: z.number(), returned: z.number() }),
  users: z.array(adminUser),
  /** Total matching the filters (for "Showing 50 of 120"). */
  matching: z.number(),
  nextCursor: z.string().nullable(),
});
export type AdminPeople = z.infer<typeof adminPeople>;

/** GET /api/admin/activity?range= */
export const adminActivity = z.object({
  range: adminRange,
  /** Every registered metric (except usage), in registry order. */
  totals: z.array(z.object({ metric: statMetric, label: z.string(), section: z.enum(STAT_SECTIONS), value: z.number(), previous: z.number().nullable() })),
  flairs: z.array(z.object({ flair: flairId, n: z.number() })),
  /** All activity combined, IST: heat[weekday 0=Mon..6=Sun][hour 0..23]. */
  heat: z.array(z.array(z.number()).length(24)).length(7),
  /** Usage counters ranked, most used first. */
  features: z.array(z.object({ metric: statMetric, label: z.string(), n: z.number() })),
  /** Per-day (or per-hour for `today`) series for each metric, for its small chart. */
  series: z.record(z.string(), z.array(z.object({ at: z.string(), n: z.number() }))),
});
export type AdminActivity = z.infer<typeof adminActivity>;

/** GET /api/admin/system: AWS and database numbers, cached 5 minutes (cost: 24 h). */
export const adminSystem = z.object({
  fetchedAt: z.string(),
  health: z.object({
    /**
     * Decided on the server (the web only shows it): `down` when the database doesn't answer,
     * `errors` when the API logged any error in the last 24 h, else `normal`.
     */
    status: z.enum(['normal', 'errors', 'down']),
    errors24h: z.number().nullable(),
    requests24h: z.number().nullable(),
    medianMs: z.number().nullable(),
    p95Ms: z.number().nullable(),
    coldStarts24h: z.number().nullable(),
  }),
  traffic: z.object({
    requests24h: z.number().nullable(),
    bytes24h: z.number().nullable(),
    cacheHitPct: z.number().nullable(),
    errorRatePct: z.number().nullable(),
  }),
  database: z.object({ bytes: z.number(), limitBytes: z.number() }),
  media: z.object({ bytes: z.number().nullable(), files: z.number().nullable() }),
  cost: z.object({ monthUsd: z.number().nullable(), forecastUsd: z.number().nullable(), budgetUsd: z.number() }),
  /** Alarms that fired in the last 7 days. */
  alerts: z.array(z.object({ name: z.string(), state: z.string(), at: z.string() })),
  /** Recent admin visits (only admins ever see this). */
  visits: z.array(z.object({ name: z.string(), at: z.string() })),
});
export type AdminSystem = z.infer<typeof adminSystem>;

/** Display only: rough rupees for USD costs. */
export const USD_TO_INR = 85;
