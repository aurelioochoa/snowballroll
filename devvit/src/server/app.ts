import { context, reddit, redis } from '@devvit/web/server';
import type { MenuItemRequest, UiResponse } from '@devvit/web/shared';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getDailyChallenge, replayDaily } from '../../../src/daily.js';
import { isDailyDay } from '../../../src/day.js';
import { readLeaderboard, savePersonalBest, leaderboardKey } from './leaderboard.js';
import { createDailyPost } from './posts.js';

export const app = new Hono();

function postDay(): string | null {
  const day = context.postData?.snowballDay;
  return context.postId && typeof day === 'string' && isDailyDay(day) ? day : null;
}

app.get('/api/daily', (c) => {
  const day = postDay();
  return day ? c.json(getDailyChallenge(day)) : c.json({ error: 'Open a Snowball Roll daily post to play its ranked challenge.' }, 404);
});

app.get('/api/leaderboard', async (c) => {
  const day = postDay();
  if (!day || c.req.query('day') !== day) return c.json({ error: 'The date does not match this post.' }, 400);
  const entries = await readLeaderboard(day);
  return c.json({ entries });
});

app.post('/api/run', bodyLimit({
  maxSize: 96 * 1024,
  onError: (c) => c.json({ error: 'The run exceeds the replay limit.' }, 413),
}), async (c) => {
  const day = postDay();
  if (!day) return c.json({ error: 'A daily post is required to save a score.' }, 404);
  const userId = context.userId;
  if (!userId) return c.json({ error: 'Sign in to Reddit to save a leaderboard score.' }, 401);

  const submission = await c.req.json().catch(() => null);
  if (submission?.day !== day || !Array.isArray(submission.inputs)) {
    return c.json({ error: 'The run does not match this post’s challenge.' }, 400);
  }

  const throttle = await redis.set(`player:${userId}:saving`, '1', {
    nx: true, expiration: new Date(Date.now() + 2_000),
  });
  if (throttle !== 'OK') return c.json({ error: 'Give your last score a moment to save, then retry.' }, 429);

  const result = replayDaily(day, submission.inputs);
  if (!result) return c.json({ error: 'This run could not be verified. Finish the daily course to submit a score.' }, 422);

  const username = await reddit.getCurrentUsername();
  if (!username) return c.json({ error: 'Sign in to Reddit to save a leaderboard score.' }, 401);
  await savePersonalBest(day, userId, username, result);

  const [entries, rank] = await Promise.all([
    readLeaderboard(day),
    redis.zRank(leaderboardKey(day), userId),
  ]);
  return c.json({ entries, rank: typeof rank === 'number' ? rank + 1 : null });
});

app.post('/internal/menu/create-daily', async (c) => {
  const request = await c.req.json<MenuItemRequest>().catch(() => null);
  const { subredditId, subredditName, userId } = context;
  if (request?.location !== 'subreddit' || request.targetId !== subredditId || !subredditName || !userId) {
    return c.json<UiResponse>({ showToast: 'This action is available to community moderators.' }, 403);
  }

  const username = await reddit.getCurrentUsername();
  const mods = username ? await reddit.getModerators({ subredditName, username, limit: 1 }).all() : [];
  if (!mods.some((mod) => mod.id === userId)) {
    return c.json<UiResponse>({ showToast: 'This action is available to community moderators.' }, 403);
  }

  const postId = await createDailyPost(subredditName);
  if (!postId) return c.json<UiResponse>({ showToast: 'Today’s post is being created. Try again in a moment.' });
  const post = await reddit.getPostById(postId);
  return c.json<UiResponse>({ navigateTo: post.url });
});

// The scheduler posts at midnight UTC. Install and upgrade post right away so a new community
// has today's challenge without waiting for midnight. createDailyPost reuses an existing post.
for (const path of ['/internal/scheduler/post-daily', '/internal/triggers/app-installed', '/internal/triggers/app-upgraded']) {
  app.post(path, async (c) => {
    const subreddit = context.subredditName;
    if (!subreddit) return c.json({ error: 'A community installation is required.' }, 400);
    const postId = await createDailyPost(subreddit);
    // Devvit expects a JSON body from internal endpoints.
    return c.json({ postId });
  });
}

app.onError((error, c) => {
  console.error(`Snowball Roll ${c.req.method} ${c.req.path}:`, error);
  if (c.req.path.startsWith('/internal/menu/')) {
    return c.json<UiResponse>({ showToast: 'Could not create the daily post. Please try again.' });
  }
  return c.json({ error: 'Snowball Roll could not complete that request. Please try again.' }, 500);
});
