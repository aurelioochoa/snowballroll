import { context, requestExpandedMode } from '@devvit/web/client';
import { isDailyDay } from '../../../src/day.js';
import './splash.css';

const dayLabel = document.querySelector<HTMLParagraphElement>('#day')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;
const day = context?.postData?.snowballDay;

if (typeof day === 'string' && isDailyDay(day)) {
  dayLabel.textContent = new Intl.DateTimeFormat('en', {
    month: 'long', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}

document.querySelector<HTMLButtonElement>('#play')!.addEventListener('click', (event) => {
  try {
    requestExpandedMode(event, 'game', { title: 'Snowball Roll Daily' });
  } catch {
    status.textContent = 'Open this post in Reddit to play.';
    status.hidden = false;
  }
});
