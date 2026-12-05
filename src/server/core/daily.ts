import { reddit, redis } from '@devvit/web/server';
import { generateDailyPuzzle } from '../../shared/solver/index';
import type { GeneratedPuzzle } from '../../shared/solver/index';
import type { LeaderEntry } from '../../shared/api';

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Today's date in UTC, "YYYY-MM-DD". All daily logic runs on UTC dates. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The calendar day before `date` ("YYYY-MM-DD"), in UTC. */
export function yesterdayUtc(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** "2026-12-09" -> "Dec 9, 2026". Pure string math, no timezone surprises. */
export function formatDateLabel(date: string): string {
  const parts = date.split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  const month = MONTHS[m - 1] ?? '';
  return `${month} ${d}, ${y}`;
}

/** Puzzle size for a date: 15x15 on Sat/Sun, 10x10 on weekdays. */
export function dailySize(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6 ? 15 : 10;
}

/**
 * The daily puzzle for a date. Deterministic: the same date always yields
 * the same puzzle, so the server regenerates it on demand instead of
 * storing the solution anywhere. Falls back to non-logic-solvable puzzles
 * if no logic-solvable one is found (practically never happens).
 */
export function getDailyPuzzle(date: string): GeneratedPuzzle {
  const first = generateDailyPuzzle(date);
  if (first) return first;
  const relaxed = generateDailyPuzzle(date, { requireLogicSolvable: false });
  if (relaxed) return relaxed;
  throw new Error(`could not generate a daily puzzle for ${date}`);
}

/** Post title for a day, e.g. "Daily Nonogram · Dec 9, 2026 · 10x10". */
export function postTitle(date: string): string {
  return `Daily Nonogram · ${formatDateLabel(date)} · ${dailySize(date)}x${dailySize(date)}`;
}

/**
 * Create the daily post for `date` in `subredditName`, unless one already
 * exists (guarded by Redis so the cron, the install trigger, and the menu
 * can never double-post a day). Records the post's date for /api/init.
 */
export async function createDailyPost(
  date: string,
  subredditName: string,
): Promise<{ postId: string; created: boolean }> {
  const existing = await redis.get(`posted:${date}`);
  if (existing) {
    return { postId: existing, created: false };
  }

  const post = await reddit.submitCustomPost({
    title: postTitle(date),
    subredditName,
  });

  await redis.set(`post:${post.id}:date`, date);
  await redis.set(`posted:${date}`, post.id);
  await redis.set('install:subreddit', subredditName);
  return { postId: post.id, created: true };
}

/** The puzzle date for a post, falling back to today (UTC) when unknown. */
export async function getPostDate(postId: string): Promise<string> {
  const stored = await redis.get(`post:${postId}:date`);
  return stored ?? todayUtc();
}

/** Top `limit` fastest solvers for a date, fastest first. */
export async function getLeaders(date: string, limit: number): Promise<LeaderEntry[]> {
  const rows = await redis.zRange(`lb:${date}`, 0, limit - 1, { by: 'rank' });
  if (rows.length === 0) return [];
  const names = await redis.mGet(rows.map((row) => `names:${row.member}`));
  return rows.map((row, i) => ({
    username: names[i] ?? 'anonymous',
    ms: row.score,
  }));
}

/**
 * Record a solve for the streak: same day keeps the count, yesterday
 * extends it by one, anything older resets to 1. Returns the new count.
 */
export async function recordSolve(userId: string, date: string): Promise<number> {
  const stored = await redis.hGetAll(`streak:${userId}`);
  const prevCount = stored.count !== undefined ? Number.parseInt(stored.count, 10) : 0;
  const prevDate = stored.lastDate;
  let count = 1;
  if (prevDate === date) {
    count = Number.isNaN(prevCount) ? 1 : prevCount;
  } else if (prevDate === yesterdayUtc(date)) {
    count = (Number.isNaN(prevCount) ? 0 : prevCount) + 1;
  }
  await redis.hSet(`streak:${userId}`, {
    count: String(count),
    lastDate: date,
  });
  return count;
}

/** Current streak for display: 0 when the last solve is older than yesterday. */
export function streakForDisplay(stored: Record<string, string>, date: string): number {
  const count = stored.count !== undefined ? Number.parseInt(stored.count, 10) : 0;
  if (Number.isNaN(count) || count <= 0) return 0;
  if (stored.lastDate === date || stored.lastDate === yesterdayUtc(date)) return count;
  return 0;
}
