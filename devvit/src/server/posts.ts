import { reddit, redis } from '@devvit/web/server';
import { utcDay } from '../../../src/day.js';
import type { T3 } from '@devvit/web/shared';

function isPostId(value: string | undefined): value is T3 {
  return typeof value === 'string' && /^t3_[a-z0-9]+$/.test(value);
}

export async function createDailyPost(subredditName: string): Promise<T3 | null> {
  const day = utcDay();
  const key = `daily:${day}:post`;
  const existing = await redis.get(key);
  if (isPostId(existing)) return existing;

  // A moderator click can land alongside the scheduler. An installation has one creator at a time.
  const lease = await redis.set(key, 'pending', { nx: true, expiration: new Date(Date.now() + 60_000) });
  if (lease !== 'OK') {
    const winner = await redis.get(key);
    return isPostId(winner) ? winner : null;
  }

  const post = await reddit.submitCustomPost({
    subredditName,
    title: `Snowball Roll Daily · ${day}`,
    entry: 'default',
    postData: { snowballDay: day },
    textFallback: { text: 'Steer down a shared daily mountain and see how tall a snowman you can build. Open this post on a supported Reddit client to play.' },
  });

  await redis.set(key, post.id);
  return post.id;
}
