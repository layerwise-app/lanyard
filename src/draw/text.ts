import { advances } from './advances';

export type Face = keyof typeof advances;

const tables = Object.fromEntries(
  Object.entries(advances).map(([face, packed]) => [
    face,
    new Map(
      packed.split(' ').map((pair) => {
        const [code, width] = pair.split(':');
        return [parseInt(code!, 36), parseInt(width!, 36)] as const;
      })
    )
  ])
) as Record<Face, Map<number, number>>;

/** Whether the font files can draw every letter. Others fall back to a system
 * font on screen and to a small picture in a PDF. */
export const canDraw = (text: string, face: Face): boolean => {
  for (const char of text) if (!tables[face].has(char.codePointAt(0)!)) return false;
  return true;
};

export function measure(text: string, face: Face, size: number): number {
  let sum = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    sum += tables[face].get(code) ?? (code > 0x2e80 ? 1050 : face === 'display' ? 900 : 680);
  }
  return (sum * size) / 1000;
}

export type Wrapped = { lines: string[]; cut: boolean; width: number };

/** Breaks text into lines. When it doesn't fit, the last line ends in "…" and
 * `cut` says so, and whoever draws it must offer the whole text elsewhere. */
export function wrap(text: string, face: Face, size: number, max: number, maxLines: number): Wrapped {
  const lines: string[] = [];
  let line = '';
  const width = (value: string) => measure(value, face, size);
  for (let word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (width(next) <= max) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // A single word wider than the box breaks at a hyphen or between letters.
    while (width(word) > max && word.length > 1) {
      let n = Array.from(word).length - 1;
      const letters = Array.from(word);
      while (n > 1 && width(`${letters.slice(0, n).join('')}-`) > max) n--;
      const dash = word.slice(0, n).lastIndexOf('-');
      if (dash > 1) n = dash + 1;
      const head = letters.slice(0, n).join('');
      lines.push(head.endsWith('-') ? head : `${head}-`);
      word = letters.slice(n).join('');
    }
    line = word;
  }
  if (line) lines.push(line);
  let cut = false;
  if (lines.length > maxLines) {
    cut = true;
    lines.length = maxLines;
    let last = Array.from(lines[maxLines - 1]!);
    while (last.length && width(`${last.join('').trimEnd()}…`) > max) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last.join('').trimEnd()}…`;
  }
  return { lines, cut, width: Math.max(0, ...lines.map(width)) };
}

/** The largest size that shows the whole text, or the smallest with a cut. */
export function fit(text: string, face: Face, sizes: number[], max: number, maxLines: number): Wrapped & { size: number } {
  let out: Wrapped = { lines: [], cut: true, width: 0 };
  let size = sizes[0]!;
  for (size of sizes) {
    out = wrap(text, face, size, max, maxLines);
    const broken = out.lines.some((line, i) => i < out.lines.length - 1 && line.endsWith('-') && !text.includes(line));
    if (!out.cut && !broken) break;
  }
  return { ...out, size };
}
