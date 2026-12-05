const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** "2026-12-09" -> "Dec 9, 2026". Pure string math, no timezone surprises. */
export function formatDateLabel(date: string): string {
  const parts = date.split('-');
  const month = MONTHS[Number(parts[1]) - 1] ?? '';
  return `${month} ${Number(parts[2])}, ${Number(parts[0])}`;
}

/** Milliseconds -> "m:ss". */
export function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Puzzle size for a date: 15x15 on Sat/Sun, 10x10 on weekdays (UTC). */
export function dailySizeForDate(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6 ? 15 : 10;
}

/** Today's date in UTC, "YYYY-MM-DD". */
export function todayUtcString(): string {
  return new Date().toISOString().slice(0, 10);
}
