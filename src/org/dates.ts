const long = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC'
});
const monthDay = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC'
});

export const isDay = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

/** "2026-05-14" to "May 14, 2026". */
export const sayDay = (day: string): string =>
  isDay(day) ? long.format(new Date(`${day}T00:00:00Z`)) : day;

/** "05-14" to "May 14". */
export const sayBirthday = (value: string): string =>
  /^\d{2}-\d{2}$/.test(value)
    ? monthDay.format(new Date(`2024-${value}T00:00:00Z`))
    : value;

/** Today as YYYY-MM-DD in a time zone. */
export function today(tz?: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeZone(tz),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);
  return parts.slice(0, 10);
}

export function safeZone(tz?: string): string {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export const localTime = (tz: string, now = new Date()): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: safeZone(tz),
    hour: 'numeric',
    minute: '2-digit',
    weekday: 'short'
  }).format(now);

/** A change time as "May 14, 2026, 3:05 PM". */
export const sayTime = (iso: string, tz?: string): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: tz ? safeZone(tz) : undefined,
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(new Date(iso));

/** Reads the date shapes spreadsheets hold. Returns '' when it can't tell. */
export function readDay(raw: string): string {
  const value = raw.trim();
  if (isDay(value)) return value;
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(value);
  if (iso) return make(+iso[1]!, +iso[2]!, +iso[3]!);
  const us = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(value);
  if (us) {
    const year = us[3]!.length === 2 ? 2000 + +us[3]! : +us[3]!;
    // Month first, as in the US, unless that can't be a month.
    return +us[1]! > 12
      ? make(year, +us[2]!, +us[1]!)
      : make(year, +us[1]!, +us[2]!);
  }
  if (/[a-z]{3}/i.test(value) && /\d{4}/.test(value)) {
    const time = Date.parse(`${value} UTC`);
    if (!Number.isNaN(time)) return new Date(time).toISOString().slice(0, 10);
  }
  return '';
}

function make(year: number, month: number, day: number): string {
  const value = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isDay(value) ? value : '';
}

/** Reads a birthday and keeps only month and day. */
export function readBirthday(raw: string): string {
  const value = raw.trim();
  if (/^\d{2}-\d{2}$/.test(value)) return readDay(`2024-${value}`) ? value : '';
  const short = /^(\d{1,2})\/(\d{1,2})$/.exec(value);
  const day = short
    ? make(2024, +short[1]!, +short[2]!)
    : readDay(value) || readDay(`${value}, 2024`);
  return day ? day.slice(5) : '';
}
