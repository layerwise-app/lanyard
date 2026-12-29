import { config } from '~/lanyard.config';
import { initials } from '~/org/text';
import type { Painter, Point } from './painter';
import { polygon } from './painter';
import { measure } from './text';

const { navy, white, yellow, red } = config.colors;

const box = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y], [x + w, y], [x + w, y + h], [x, y + h]
];
const disc = (r: number): Point[] =>
  Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r];
  });

type Pattern = {
  /** Ground color, then shapes on top of it. */
  ground: string;
  marks: [string, Point[]][];
  ink: string;
  /** Letter size, and its middle when that isn't the middle of the flag. */
  size?: number;
  middle?: number;
  /** Two halves: each letter sits in its own, in its own color. */
  halves?: string;
};

const corners = (s: number, all = false): Point[][] => [
  box(0, 0, s, s),
  box(1 - s, 1 - s, s, s),
  ...(all ? [box(1 - s, 0, s, s), box(0, 1 - s, s, s)] : [])
];
const arms = (w: number): Point[][] => [
  [[0, 0], [w, 0], [0.32 + w, 0.3], [0.32 - w, 0.3]],
  [[1, 0], [1 - w, 0], [0.68 - w, 0.3], [0.68 + w, 0.3]],
  [[0, 1], [w, 1], [0.32 + w, 0.7], [0.32 - w, 0.7]],
  [[1, 1], [1 - w, 1], [0.68 - w, 0.7], [0.68 + w, 0.7]]
];
const on = (color: string, shapes: Point[][]): [string, Point[]][] => shapes.map((shape) => [color, shape]);

/** 1 flag per letter, after the international code flags. The marks stay out of
 * the way of the letters, so that 2 initials can be read at 24 px. */
const patterns: Record<string, Pattern> = {
  A: { ground: white, marks: on(navy, [[[0.45, 0], [1, 0], [0.9, 0.5], [1, 1], [0.45, 1]]]), ink: navy, halves: white, size: 0.42 },
  B: { ground: white, marks: on(red, [[[0, 0], [1, 0], [0.9, 0.5], [1, 1], [0, 1]]]), ink: white, size: 0.43 },
  C: { ground: white, marks: [...on(navy, [box(0, 0, 1, 0.14), box(0, 0.86, 1, 0.14)]), ...on(red, [box(0, 0.22, 1, 0.07), box(0, 0.71, 1, 0.07)])], ink: navy, size: 0.45 },
  D: { ground: yellow, marks: on(navy, [box(0, 0.2, 1, 0.6)]), ink: yellow },
  E: { ground: red, marks: on(navy, [box(0, 0, 1, 0.3)]), ink: white, middle: 0.65 },
  F: { ground: white, marks: on(red, [[[0.5, -0.12], [1.12, 0.5], [0.5, 1.12], [-0.12, 0.5]]]), ink: white, size: 0.42 },
  G: { ground: yellow, marks: on(navy, [box(0, 0, 0.1, 1), box(0.9, 0, 0.1, 1)]), ink: navy, size: 0.42 },
  H: { ground: white, marks: on(red, [box(0.5, 0, 0.5, 1)]), ink: red, halves: white },
  I: { ground: yellow, marks: on(navy, [disc(0.45)]), ink: yellow, size: 0.42 },
  J: { ground: navy, marks: on(white, [box(0, 0.27, 1, 0.46)]), ink: navy },
  K: { ground: yellow, marks: on(navy, [box(0.5, 0, 0.5, 1)]), ink: navy, halves: yellow },
  L: { ground: yellow, marks: on(navy, corners(0.28)), ink: navy, size: 0.45 },
  M: { ground: navy, marks: on(white, arms(0.13)), ink: white },
  N: { ground: white, marks: on(navy, corners(0.28, true)), ink: navy, size: 0.45 },
  O: { ground: yellow, marks: on(red, [[[0.45, 0], [1, 0], [1, 0.55]]]), ink: navy, size: 0.44, middle: 0.63 },
  P: { ground: navy, marks: on(white, [box(0.13, 0.2, 0.74, 0.6)]), ink: navy, size: 0.42 },
  Q: { ground: yellow, marks: [], ink: navy, size: 0.48 },
  R: { ground: red, marks: on(yellow, [box(0.39, 0, 0.22, 0.27), box(0.39, 0.73, 0.22, 0.27)]), ink: white },
  S: { ground: white, marks: on(navy, [box(0.1, 0.18, 0.8, 0.64)]), ink: white, size: 0.42 },
  T: { ground: white, marks: on(red, [box(0, 0, 1, 0.24), box(0, 0.76, 1, 0.24)]), ink: navy },
  U: { ground: white, marks: on(red, corners(0.28, true)), ink: red, size: 0.45 },
  V: { ground: white, marks: on(red, arms(0.13)), ink: red },
  W: { ground: navy, marks: [[white, box(0.1, 0.14, 0.8, 0.72)], [red, box(0.15, 0.2, 0.7, 0.6)]], ink: white, size: 0.38 },
  X: { ground: white, marks: on(navy, [box(0.39, 0, 0.22, 0.27), box(0.39, 0.73, 0.22, 0.27)]), ink: navy },
  Y: { ground: red, marks: on(yellow, [[[0, 0], [0.42, 0], [0, 0.42]], [[1, 1], [0.58, 1], [1, 0.58]]]), ink: white, size: 0.44 },
  Z: { ground: navy, marks: [[yellow, [[0, 0], [1, 0], [0.7, 0.27], [0.3, 0.27]]], [red, [[0, 1], [1, 1], [0.7, 0.73], [0.3, 0.73]]]], ink: white }
};

/** Someone's initials as a signal flag, in a square. */
export function drawFlag(p: Painter, name: string, x: number, y: number, size: number) {
  const letters = Array.from(initials(name));
  const first = letters[0]!.normalize('NFD')[0]!;
  const flag = patterns[first] ?? patterns.Q!;
  p.rect(x, y, size, size, { fill: flag.ground });
  const square: Point[] = box(x, y, size, size);
  p.clip(square, () => {
    for (const [color, shape] of flag.marks)
      p.shape(polygon(shape.map(([px, py]): Point => [x + px * size, y + py * size])), { fill: color });
  });
  let font = size * (flag.size ?? 0.46);
  const middle = y + size * (flag.middle ?? 0.5);
  // Swallowtails: the letters end well before the notch, which starts at 0.9.
  const tail = first === 'A' || first === 'B';
  if (flag.halves) {
    const widest = Math.max(...letters.map((letter) => measure(letter, 'display', font)));
    const room = size * (tail ? 0.33 : 0.42);
    if (widest > room) font *= room / widest;
    const base = middle + font * 0.355;
    p.text(letters[0]!, x + size * (tail ? 0.235 : 0.26), base, 'display', font, flag.ink, 'center');
    if (letters[1]) p.text(letters[1], x + size * (tail ? 0.645 : 0.74), base, 'display', font, flag.halves, 'center');
    return;
  }
  const text = letters.join('');
  const width = measure(text, 'display', font);
  const max = size * (tail ? 0.7 : first === 'I' || first === 'F' || first === 'W' ? 0.68 : first === 'P' || first === 'G' || first === 'S' ? 0.7 : 0.82);
  if (width > max) font *= max / width;
  p.text(text, x + size * (tail ? 0.445 : 0.5), middle + font * 0.355, 'display', font, flag.ink, 'center');
}
