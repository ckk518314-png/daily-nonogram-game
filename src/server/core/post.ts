import { context } from '@devvit/web/server';
import { createDailyPost, todayUtc } from './daily';

export async function createPost(): Promise<{ postId: string; created: boolean }> {
  return await createDailyPost(todayUtc(), context.subredditName);
}
