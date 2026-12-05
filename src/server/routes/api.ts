import { Hono } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import { EMPTY, FILLED, UNKNOWN, solutionMatchesClues } from '../../shared/solver/index';
import type {
  ErrorResponse,
  InitResponse,
  SaveRequest,
  SaveResponse,
  SavedProgress,
  SubmitRequest,
  SubmitResponse,
} from '../../shared/api';
import {
  getDailyPuzzle,
  getLeaders,
  getPostDate,
  recordSolve,
  streakForDisplay,
} from '../core/daily';

export const api = new Hono();

const DAY_MS = 24 * 3600 * 1000;
const MIN_SOLVE_MS = 5000;

function parseStoredInt(value: string | undefined): number {
  if (value === undefined) return 0;
  const n = Number.parseInt(value, 10);
  return Number.isNaN(n) ? 0 : n;
}

api.get('/init', async (c) => {
  const { postId, userId } = context;

  if (!postId) {
    console.error('API Init Error: postId not found in devvit context');
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'postId is required but missing from context',
      },
      400,
    );
  }

  try {
    const date = await getPostDate(postId);
    const generated = getDailyPuzzle(date);
    const size = generated.def.width;
    const username = context.username ?? (await reddit.getCurrentUsername()) ?? 'anonymous';

    let saved: SavedProgress | null = null;
    let bestMs: number | null = null;
    let streak = 0;

    if (userId) {
      const save = await redis.hGetAll(`save:${userId}:${date}`);
      if (save.grid !== undefined && save.grid.length > 0) {
        const grid = save.grid.split(',').map(Number);
        const valid =
          grid.length === size * size &&
          grid.every((v) => v === UNKNOWN || v === EMPTY || v === FILLED);
        if (valid) {
          saved = {
            grid,
            mistakes: parseStoredInt(save.mistakes),
            elapsedMs: parseStoredInt(save.elapsedMs),
          };
        }
      }
      bestMs = (await redis.zScore(`lb:${date}`, userId)) ?? null;
      const storedStreak = await redis.hGetAll(`streak:${userId}`);
      streak = streakForDisplay(storedStreak, date);
    }

    const leaders = await getLeaders(date, 10);

    return c.json<InitResponse>({
      type: 'init',
      postId,
      date,
      size,
      def: generated.def,
      username,
      loggedIn: userId !== undefined,
      saved,
      bestMs,
      streak,
      leaders,
    });
  } catch (err) {
    console.error(`API Init Error for post ${postId}:`, err);
    const message = err instanceof Error ? `Initialization failed: ${err.message}` : 'Unknown error during initialization';
    return c.json<ErrorResponse>({ status: 'error', message }, 400);
  }
});

api.post('/submit', async (c) => {
  const { postId, userId } = context;

  if (!postId) {
    return c.json<ErrorResponse>({ status: 'error', message: 'postId is required' }, 400);
  }
  if (!userId) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Log in to Reddit to save your score' },
      401,
    );
  }

  let body: SubmitRequest;
  try {
    body = await c.req.json<SubmitRequest>();
  } catch {
    return c.json<ErrorResponse>({ status: 'error', message: 'invalid JSON body' }, 400);
  }

  const { elapsedMs, mistakes, grid } = body;
  if (!Number.isFinite(elapsedMs) || elapsedMs < MIN_SOLVE_MS || elapsedMs > DAY_MS) {
    return c.json<ErrorResponse>({ status: 'error', message: 'invalid solve time' }, 400);
  }
  if (!Number.isInteger(mistakes) || mistakes < 0) {
    return c.json<ErrorResponse>({ status: 'error', message: 'invalid mistakes' }, 400);
  }

  try {
    const date = await getPostDate(postId);
    const generated = getDailyPuzzle(date);
    const size = generated.def.width;

    if (
      !Array.isArray(grid) ||
      grid.length !== size * size ||
      grid.some((v) => v !== EMPTY && v !== FILLED)
    ) {
      return c.json<ErrorResponse>({ status: 'error', message: 'invalid grid' }, 400);
    }

    // Server-side verification: the submitted grid must match the daily
    // solution cell for cell, and satisfy the clues independently.
    const solution = generated.solution;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] !== solution[i]) {
        return c.json<ErrorResponse>(
          { status: 'error', message: 'grid does not match the solution' },
          400,
        );
      }
    }
    if (!solutionMatchesClues(Int8Array.from(grid), generated.def)) {
      return c.json<ErrorResponse>(
        { status: 'error', message: 'grid does not satisfy the clues' },
        400,
      );
    }

    const username = context.username ?? (await reddit.getCurrentUsername()) ?? 'anonymous';
    const prevBest = await redis.zScore(`lb:${date}`, userId);
    const isNewBest = prevBest === undefined || elapsedMs < prevBest;
    if (isNewBest) {
      await redis.zAdd(`lb:${date}`, { member: userId, score: elapsedMs });
      await redis.set(`names:${userId}`, username);
    }
    const bestMs = isNewBest ? elapsedMs : (prevBest ?? elapsedMs);
    const streak = await recordSolve(userId, date);
    await redis.del(`save:${userId}:${date}`);
    const leaders = await getLeaders(date, 10);

    return c.json<SubmitResponse>({
      type: 'submit',
      ok: true,
      isNewBest,
      bestMs,
      streak,
      leaders,
    });
  } catch (err) {
    console.error(`API Submit Error for post ${postId}:`, err);
    const message = err instanceof Error ? `Submit failed: ${err.message}` : 'Unknown error during submit';
    return c.json<ErrorResponse>({ status: 'error', message }, 400);
  }
});

api.post('/save', async (c) => {
  const { postId, userId } = context;

  if (!postId) {
    return c.json<ErrorResponse>({ status: 'error', message: 'postId is required' }, 400);
  }
  if (!userId) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Log in to Reddit to save progress' },
      401,
    );
  }

  let body: SaveRequest;
  try {
    body = await c.req.json<SaveRequest>();
  } catch {
    return c.json<ErrorResponse>({ status: 'error', message: 'invalid JSON body' }, 400);
  }

  try {
    const date = await getPostDate(postId);
    const generated = getDailyPuzzle(date);
    const size = generated.def.width;

    if (
      !Array.isArray(body.grid) ||
      body.grid.length !== size * size ||
      body.grid.some((v) => v !== UNKNOWN && v !== EMPTY && v !== FILLED)
    ) {
      return c.json<ErrorResponse>({ status: 'error', message: 'invalid grid' }, 400);
    }
    if (
      !Number.isInteger(body.mistakes) ||
      body.mistakes < 0 ||
      !Number.isFinite(body.elapsedMs) ||
      body.elapsedMs < 0
    ) {
      return c.json<ErrorResponse>({ status: 'error', message: 'invalid progress' }, 400);
    }

    await redis.hSet(`save:${userId}:${date}`, {
      grid: body.grid.join(','),
      mistakes: String(body.mistakes),
      elapsedMs: String(Math.floor(body.elapsedMs)),
    });
    return c.json<SaveResponse>({ type: 'save', ok: true });
  } catch (err) {
    console.error(`API Save Error for post ${postId}:`, err);
    const message = err instanceof Error ? `Save failed: ${err.message}` : 'Unknown error during save';
    return c.json<ErrorResponse>({ status: 'error', message }, 400);
  }
});
