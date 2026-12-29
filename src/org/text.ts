/** Lower case, without accents: "Søren Núñez" becomes "soren nunez". */
export function fold(value: string): string {
  return value
    .replace(/[øØ]/g, 'o')
    .replace(/[łŁ]/g, 'l')
    .replace(/[đĐðÐ]/g, 'd')
    .replace(/ß/g, 'ss')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[œŒ]/g, 'oe')
    .replace(/[þÞ]/g, 'th')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const words = (value: string): string[] =>
  fold(value)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Plain text only: no tags, no control characters, no runs of spaces. */
export function cleanText(value: unknown, max = 400): string {
  let text = String(value ?? '');
  text = text.replace(
    /<\s*(script|style|iframe|object|svg)\b[\s\S]*?(<\s*\/\s*\1\s*>|$)/gi,
    ' '
  );
  // Only things shaped like tags go, so "crews < 10 people" stays as written.
  text = text.replace(/<\/?[a-z!][^>]*>/gi, ' ');
  // eslint-disable-next-line no-control-regex
  text = text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ');
  return text.replace(/\s+/g, ' ').trim().slice(0, max);
}

export function initials(name: string): string {
  const parts = name
    .replace(/\(.*?\)|,.*$/g, ' ')
    .split(/[\s-]+/)
    .filter((part) => /\p{L}|\p{N}/u.test(part));
  const first = parts[0] ?? '?';
  const last = parts.length > 1 ? parts[parts.length - 1]! : '';
  const letter = (part: string) =>
    (Array.from(part).find((char) => /\p{L}|\p{N}/u.test(char)) ?? '').toUpperCase();
  return letter(first) + letter(last) || '?';
}

/** Damerau-Levenshtein distance, giving up above `max`. */
export function distance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        value = Math.min(value, before[j - 2]! + 1);
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length]!;
}

export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function listOf(items: string[]): string {
  if (items.length < 3) return items.join(' and ');
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

export const firstName = (name: string): string => name.split(/\s+/)[0] ?? name;

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
