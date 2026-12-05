import { Hono } from 'hono';
import { context, redis } from '@devvit/web/server';
import { createDailyPost, todayUtc } from '../core/daily';

export const cron = new Hono();

cron.post('/daily-post', async (c) => {
  try {
    const date = todayUtc();
    const subreddit =
      context.subredditName || (await redis.get('install:subreddit')) || '';
    if (!subreddit) {
      console.error('daily-post cron: no subreddit in context or install record');
      return c.json(
        { status: 'error', message: 'no subreddit available for the daily post' },
        400,
      );
    }

    const { postId, created } = await createDailyPost(date, subreddit);
    return c.json(
      {
        status: 'success',
        message: created
          ? `created daily post ${postId} for ${date}`
          : `daily post already exists for ${date}: ${postId}`,
      },
      200,
    );
  } catch (error) {
    console.error('daily-post cron failed:', error);
    const message = error instanceof Error ? error.message : 'unknown error';
    return c.json({ status: 'error', message }, 500);
  }
});
