import type { Face } from './text';

export type Pen = { fill?: string; stroke?: string; width?: number; dash?: number[] };
export type Point = [number, number];
/** M and L take a point, C takes 3 points, Z closes. */
export type Segment = ['M', Point] | ['L', Point] | ['C', Point, Point, Point] | ['Z'];

/** The few marks a chart is made of. Canvas, SVG, and PDF each implement it. */
export type Painter = {
  rect(x: number, y: number, w: number, h: number, pen: Pen): void;
  line(x1: number, y1: number, x2: number, y2: number, pen: Pen): void;
  shape(segments: Segment[], pen: Pen): void;
  /** `y` is the baseline. */
  text(value: string, x: number, y: number, face: Face, size: number, fill: string, align?: 'left' | 'center' | 'right'): void;
  /** A square portrait. Returns false when it isn't ready yet. */
  photo(src: string, x: number, y: number, size: number): boolean;
  /** Signal flag. Canvas keeps ready-made copies. */
  flag(name: string, x: number, y: number, size: number): void;
  clip(points: Point[], inside: () => void): void;
  fade(alpha: number, inside: () => void): void;
};

export const polygon = (points: Point[]): Segment[] => [
  ...points.map((point, i): Segment => [i ? 'L' : 'M', point]),
  ['Z']
];

/** Where a portrait lives. Files in public/ come in 3 sizes. */
export function photoUrl(photo: string, pixels: number, base = '/api/photo'): string {
  if (!photo || photo.startsWith('data:')) return photo;
  if (photo.startsWith('portraits/')) {
    const size = pixels <= 96 ? 96 : pixels <= 240 ? 240 : 640;
    return `/${photo}-${size}.webp`;
  }
  return `${base}/${photo}`;
}
