import { context, exitExpandedMode, showShareSheet, showToast } from '@devvit/web/client';
import type { DailyHost, DailyLeaderboardEntry } from '../../../src/daily.js';
import { isDailyDay } from '../../../src/day.js';
import './game.css';

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, init);
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'The daily challenge is unavailable.');
  return body as T;
}

const host: DailyHost = {
  async getDay() {
    const pinnedDay = context?.postData?.snowballDay;
    if (typeof pinnedDay === 'string' && isDailyDay(pinnedDay)) return pinnedDay;
    return (await api<{ day: string }>('daily')).day;
  },
  async getLeaderboard(day) {
    return (await api<{ entries: DailyLeaderboardEntry[] }>(`leaderboard?day=${encodeURIComponent(day)}`)).entries;
  },
  submit(day, inputs) {
    return api('run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ day, inputs }),
    });
  },
  async share(text) {
    try {
      await showShareSheet({ title: 'Snowball Roll Daily', text });
    } catch {
      await navigator.clipboard.writeText(text);
      showToast('Result copied. You can paste it in the daily post discussion.');
    }
  },
};

if (context) Object.assign(window, { __snowballDailyHost: host });

const boot = document.querySelector<HTMLElement>('#boot')!;
const exit = document.querySelector<HTMLButtonElement>('#exit')!;
const bootStatus = document.querySelector<HTMLElement>('#boot-status')!;

import('../../../src/main.js').then(() => {
  boot.hidden = true;
}).catch((error: unknown) => {
  console.error('Snowball Roll could not start', error);
  bootStatus.textContent = 'Snowball Roll could not start. Open the post in an updated Reddit app or a browser with 3D graphics enabled.';
  exit.hidden = false;
});

exit.addEventListener('click', (event) => {
  try {
    exitExpandedMode(event);
  } catch {
    bootStatus.textContent = 'Use your device’s back button to return to the post.';
  }
});
