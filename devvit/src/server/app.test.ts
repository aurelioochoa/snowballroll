import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDailyChallenge, replayDaily } from '../../../src/daily.js';
import { utcDay } from '../../../src/day.js';
import { STEP } from '../../../src/sim/constants.js';
import { generateCourse } from '../../../src/sim/course.js';
import { createRun, startRun, stepRun } from '../../../src/sim/run.js';
import { app } from './app.js';

const platform = vi.hoisted(() => {
  const context = {
    postId: 't3_ridge' as string | undefined,
    postData: { snowballDay: '2026-12-08' },
    subredditId: 't5_ridge',
    subredditName: 'snowball-playtest',
    userId: 't2_winter' as string | undefined,
  };
  const values = new Map<string, string>();
  const boards = new Map<string, Map<string, number>>();

  function set(key: string, value: string, options?: { nx?: boolean }) {
    if (options?.nx && values.has(key)) return '';
    values.set(key, value);
    return 'OK';
  }

  function add(key: string, { member, score }: { member: string; score: number }) {
    const members = boards.get(key) ?? new Map<string, number>();
    members.set(member, score);
    boards.set(key, members);
    return 1;
  }

  function rows(key: string) {
    return [...(boards.get(key) ?? [])]
      .sort(([idA, scoreA], [idB, scoreB]) => scoreA - scoreB || idA.localeCompare(idB))
      .map(([member, score]) => ({ member, score }));
  }

  return {
    context, values, boards,
    redis: {
      set: vi.fn(set), get: vi.fn(async (key: string) => values.get(key)),
      mGet: vi.fn(async (keys: string[]) => keys.map((key) => values.get(key))),
      zRange: vi.fn(async (key: string, start: number, stop: number) => rows(key).slice(start, stop + 1)),
      zRank: vi.fn(async (key: string, user: string) => {
        const rank = rows(key).findIndex(({ member }) => member === user);
        return rank === -1 ? undefined : rank;
      }),
      watch: vi.fn(async () => {
        const updates: (() => number | string)[] = [];
        return {
          unwatch: vi.fn(), discard: vi.fn(), multi: vi.fn(),
          set: (key: string, value: string) => updates.push(() => set(key, value)),
          zAdd: (key: string, row: { member: string; score: number }) => updates.push(() => add(key, row)),
          exec: () => updates.map((apply) => apply()),
        };
      }),
    },
    reddit: {
      getCurrentUsername: vi.fn(async () => 'Winter'),
      getModerators: vi.fn(() => ({ all: async () => [{ id: 't2_winter' }] })),
      submitCustomPost: vi.fn(async () => ({ id: 't3_ridge' })),
      getPostById: vi.fn(async () => ({ url: '/r/snowball-playtest/comments/ridge' })),
    },
  };
});

vi.mock('@devvit/web/server', () => platform);

const day = '2026-12-08';
const course = generateCourse(getDailyChallenge(day).seed);

function trace(steer: number) {
  const run = createRun(course, { gentle: false });
  startRun(run);
  const input = { steer: steer / 100 };
  let ticks = 0;
  while (run.phase !== 'done' && ticks < 9000) {
    stepRun(run, input, STEP);
    ticks++;
  }
  return [[ticks, steer]] as const;
}

function post(path: string, json: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(json),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  platform.values.clear();
  platform.boards.clear();
  Object.assign(platform.context, { postId: 't3_ridge', userId: 't2_winter' });
  platform.context.postData.snowballDay = day;
});

describe('daily endpoints', () => {
  it('loads the date pinned to the Reddit post and rejects an impossible date', async () => {
    const response = await app.request('/api/daily');
    expect(await response.json()).toEqual(getDailyChallenge(day));
    platform.context.postData.snowballDay = '2026-02-31';
    expect((await app.request('/api/daily')).status).toBe(404);
  });

  it('rejects requests for another day and unverified runs before saving', async () => {
    expect((await app.request('/api/leaderboard?day=2026-12-09')).status).toBe(400);
    expect((await post('/api/run', { day: '2026-12-09', inputs: trace(0) })).status).toBe(400);
    expect((await post('/api/run', { day, inputs: [[10, 0]], heightCm: 999_999 })).status).toBe(422);
    expect(platform.redis.watch).not.toHaveBeenCalled();
  });

  it('allows signed-out play and leaderboard reading while refusing score submissions', async () => {
    platform.context.userId = undefined;
    expect((await app.request('/api/daily')).status).toBe(200);
    expect((await app.request(`/api/leaderboard?day=${day}`)).status).toBe(200);
    expect((await post('/api/run', { day, inputs: trace(0) })).status).toBe(401);
    expect(platform.redis.set).not.toHaveBeenCalled();
  });

  it('uses the replayed height and kit and preserves the personal best on a weaker retry', async () => {
    const choices = [trace(0), trace(-100), trace(100)].map((inputs) => ({ inputs, result: replayDaily(day, inputs)! }));
    choices.sort((a, b) => b.result.heightCm - a.result.heightCm);
    const best = choices[0]!;
    const low = choices[choices.length - 1]!;
    expect(best.result.heightCm).toBeGreaterThan(low.result.heightCm);
    const first = await post('/api/run', { day, inputs: best.inputs, heightCm: 999_999, kitMask: 31 });
    const entries = [{ name: 'Winter', heightCm: best.result.heightCm, kitMask: best.result.kitMask }];
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ entries, rank: 1 });
    platform.values.delete('player:t2_winter:saving');
    const retry = await post('/api/run', { day, inputs: low.inputs });
    expect(await retry.json()).toEqual({ entries, rank: 1 });
    expect(await (await app.request(`/api/leaderboard?day=${day}`)).json()).toEqual({ entries });
  });
});

describe('daily post creation', () => {
  it('restricts the menu action to subreddit moderators', async () => {
    const response = await post('/internal/menu/create-daily', { location: 'subreddit', targetId: 't5_other' });
    expect(response.status).toBe(403);
    expect(platform.reddit.submitCustomPost).not.toHaveBeenCalled();
  });

  it('reuses the scheduled post when a moderator opens or creates the same day', async () => {
    const scheduled = await post('/internal/scheduler/post-daily', {});
    expect(await scheduled.json()).toEqual({ postId: 't3_ridge' });
    const manual = await post('/internal/menu/create-daily', { location: 'subreddit', targetId: 't5_ridge' });
    expect(await manual.json()).toEqual({ navigateTo: '/r/snowball-playtest/comments/ridge' });
    expect(platform.reddit.submitCustomPost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      title: `Snowball Roll Daily · ${utcDay()}`,
      entry: 'default',
      postData: { snowballDay: utcDay() },
    }));
  });

  it('opens today’s challenge when a community installs or upgrades the app, without duplicating it', async () => {
    const installed = await post('/internal/triggers/app-installed', { type: 'AppInstall' });
    expect(await installed.json()).toEqual({ postId: 't3_ridge' });
    const upgraded = await post('/internal/triggers/app-upgraded', { type: 'AppUpgrade' });
    expect(await upgraded.json()).toEqual({ postId: 't3_ridge' });
    expect(await (await post('/internal/scheduler/post-daily', {})).json()).toEqual({ postId: 't3_ridge' });
    expect(platform.reddit.submitCustomPost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      subredditName: 'snowball-playtest',
      postData: { snowballDay: utcDay() },
    }));
  });
});
