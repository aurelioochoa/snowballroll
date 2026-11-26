export const DAY_MS = 86_400_000;

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function isDailyDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && utcDay(date) === day;
}

export function shiftDay(day: string, offset: number): string {
  return utcDay(new Date(Date.parse(`${day}T00:00:00Z`) + offset * DAY_MS));
}
