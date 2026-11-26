import { redis } from '@devvit/web/server';
import { countKit } from '../../../src/daily.js';
import type { DailyLeaderboardEntry, DailyResult } from '../../../src/daily.js';

const LEADERS_SHOWN = 10;
const RATING_STRIDE = 256;
const MASK_STRIDE = 32;

export function leaderboardKey(day: string): string {
  return `daily:${day}:leaders`;
}

function personalKey(day: string, userId: string): string {
  return `daily:${day}:best:${userId}`;
}

function nameKey(userId: string): string {
  return `player:${userId}:name`;
}

export async function readLeaderboard(day: string): Promise<DailyLeaderboardEntry[]> {
  const rows = await redis.zRange(leaderboardKey(day), 0, LEADERS_SHOWN - 1, { by: 'rank' });
  if (!rows.length) return [];
  const names = await redis.mGet(rows.map(({ member }) => nameKey(member)));
  return rows.map(({ score }, index) => ({
    name: names[index] ?? 'Redditor',
    heightCm: Math.floor(-score / RATING_STRIDE),
    kitMask: -score % MASK_STRIDE,
  }));
}

export async function savePersonalBest(day: string, userId: string, username: string, result: DailyResult): Promise<void> {
  // Reverse sign so ZRANK and the default ascending range both put the tallest run first.
  // Gear count breaks height ties. The remaining bits retain the silhouette of the winning kit.
  const rating = -(result.heightCm * RATING_STRIDE + countKit(result.kitMask) * MASK_STRIDE + result.kitMask);
  const personal = personalKey(day, userId);

  for (let attempt = 0; attempt < 3; attempt++) {
    const transaction = await redis.watch(personal);
    let started = false;
    try {
      const best = await redis.get(personal);
      if (best !== undefined && Number(best) <= rating) {
        await transaction.unwatch();
        return;
      }
      await transaction.multi();
      started = true;
      await transaction.set(personal, String(rating));
      await transaction.set(nameKey(userId), username);
      await transaction.zAdd(leaderboardKey(day), { member: userId, score: rating });
      const replies = await transaction.exec();
      if (replies.length === 3) return;
    } catch (error) {
      if (started) await transaction.discard().catch(() => {});
      else await transaction.unwatch().catch(() => {});
      throw error;
    }
  }
  throw new Error('The personal best changed during all save attempts');
}
