import { countKit, type DailyChallenge, type DailyHost, type DailyLeaderboardEntry } from '../daily.js';
import { formatHeight, getLanguage, t } from '../i18n/index.js';

export interface DailyRunView {
  challenge: DailyChallenge;
  heightCm: number;
  kitMask: number;
  badge: boolean;
  streak: number;
  bestHeightCm: number;
  loadScores?: () => ReturnType<DailyHost['getLeaderboard']>;
  postScore?: () => ReturnType<DailyHost['submit']>;
  share?: DailyHost['share'];
}

export function displayDay(day: string): string {
  return new Intl.DateTimeFormat(getLanguage(), { month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${day}T00:00:00Z`));
}

export function goalLabel(challenge: DailyChallenge): string {
  const { heightCm, kitCount } = challenge.goal;
  const height = formatHeight(heightCm / 100);
  if (!heightCm) return t('goalKit', { count: kitCount });
  if (!kitCount) return t('goalHeight', { height });
  return t('goalBoth', { height, count: kitCount });
}

function textElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function action(label: string, handler: () => void): HTMLButtonElement {
  const button = textElement('button', 'btn-secondary daily-action', label);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

export function renderDailyResults(view: DailyRunView): HTMLElement {
  const panel = document.createElement('section');
  panel.className = 'daily-summary';
  panel.setAttribute('aria-label', t('daily'));

  const goal = textElement('p', 'daily-result-goal', view.badge ? `🏅 ${t('badgeEarned')}` : goalLabel(view.challenge));
  const best = t('dailyBest', { height: formatHeight(view.bestHeightCm / 100, 2) });
  const streak = t('dailyStreak', { count: view.streak });
  panel.append(goal, textElement('p', 'daily-result-best', `${best} · ${streak}`));

  const actions = document.createElement('div');
  actions.className = 'daily-actions';
  const status = textElement('p', 'daily-status', '');
  status.setAttribute('role', 'status');

  const shareText = t('shareText', {
    day: view.challenge.day,
    height: formatHeight(view.heightCm / 100, 2),
    kit: countKit(view.kitMask),
    badge: view.badge ? '🏅' : '',
  }).trim();
  const share = action(t('shareRun'), () => {
    const request = view.share ? view.share(shareText) : copyResult(shareText);
    void request.then(() => {
      status.textContent = t('shared');
    }).catch(() => {
      status.textContent = t('shareFallback');
      let field = panel.querySelector<HTMLTextAreaElement>('.share-slip');
      if (!field) {
        field = document.createElement('textarea');
        field.className = 'share-slip';
        field.setAttribute('aria-label', t('shareRun'));
        field.readOnly = true;
        field.value = shareText;
        status.after(field);
      }
      field.focus();
      field.select();
    });
  });

  let board: HTMLElement | undefined;
  if (view.loadScores) {
    board = document.createElement('section');
    board.className = 'daily-board';
    const title = textElement('h3', 'daily-board-title', t('board'));
    const scores = document.createElement('ol');
    const empty = textElement('p', 'daily-board-empty', t('loadingDaily'));
    board.append(title, scores, empty);

    const updateBoard = (entries: DailyLeaderboardEntry[]) => {
      scores.replaceChildren(...entries.slice(0, 5).map((entry) => {
        const row = document.createElement('li');
        row.append(textElement('span', 'daily-player', entry.name), textElement('strong', 'daily-score', formatHeight(entry.heightCm / 100, 2)));
        return row;
      }));
      empty.textContent = entries.length ? '' : t('boardEmpty');
    };

    let submitted = false;
    void view.loadScores().then((entries) => {
      if (!submitted) updateBoard(entries);
    }).catch(() => {
      if (!submitted) empty.textContent = t('dailyUnavailable');
    });

    if (view.postScore) {
      const publish = view.postScore;
      const post = action(t('postScore'), () => {
        if (post.disabled) return;
        post.disabled = true;
        status.textContent = t('posting');
        void publish().then(({ rank, entries }) => {
          submitted = true;
          post.textContent = t('posted');
          status.textContent = rank ? t('scoreRank', { rank }) : t('posted');
          updateBoard(entries);
        }).catch(() => {
          post.disabled = false;
          status.textContent = t('scoreFailed');
        });
      });
      actions.append(post);
    }
  }
  actions.append(share);
  panel.append(actions, status);
  if (board) panel.append(board);
  return panel;
}

async function copyResult(text: string): Promise<void> {
  if (!navigator.clipboard) throw new Error('Clipboard unavailable');
  await navigator.clipboard.writeText(text);
}
