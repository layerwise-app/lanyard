import { config } from '~/lanyard.config';
import { initials } from '~/org/text';
import { drawFlag } from './flag';
import { type Painter, type Pen, type Point, type Segment, photoUrl } from './painter';
import type { Face } from './text';

const fonts: Record<Face, (size: number) => string> = {
  display: (size) => `${size}px '${config.fonts.display}', sans-serif`,
  body: (size) => `${size}px '${config.fonts.body}', sans-serif`,
  strong: (size) => `600 ${size}px '${config.fonts.body}', sans-serif`
};

/** Fonts must be in before the first stroke, or the canvas draws Arial. */
export const loadFonts = (): Promise<unknown> =>
  Promise.all(Object.values(fonts).map((font) => document.fonts.load(font(20), 'Aé')));

/** Portraits, kept while the page is open. */
export class Pictures {
  private images = new Map<string, HTMLImageElement | 'waiting' | 'missing'>();
  private flags = new Map<string, HTMLCanvasElement>();
  private onReady: () => void;
  base: string;
  constructor(onReady: () => void, base = '/api/photo') {
    this.onReady = onReady;
    this.base = base;
  }
  get(src: string, pixels: number): HTMLImageElement | null {
    const url = photoUrl(src, pixels, this.base);
    const have = this.images.get(url);
    if (have instanceof HTMLImageElement) return have;
    if (!have) {
      this.images.set(url, 'waiting');
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        this.images.set(url, image);
        this.onReady();
      };
      image.onerror = () => this.images.set(url, 'missing');
      image.src = url;
    }
    // Until the sharp one is in, a smaller one will do.
    for (const smaller of [240, 96]) {
      const other = this.images.get(photoUrl(src, smaller, this.base));
      if (other instanceof HTMLImageElement) return other;
    }
    return null;
  }
  /** Resolves when every portrait has loaded or failed. */
  async load(srcs: string[], pixels: number): Promise<void> {
    await Promise.all(
      [...new Set(srcs)].map(async (src) => {
        const url = photoUrl(src, pixels, this.base);
        if (this.images.get(url) instanceof HTMLImageElement) return;
        const image = new Image();
        image.src = url;
        try {
          await image.decode();
          this.images.set(url, image);
        } catch {
          this.images.set(url, 'missing');
        }
      })
    );
  }
  flag(name: string, pixels: number): HTMLCanvasElement {
    const size = pixels <= 24 ? 24 : pixels <= 48 ? 48 : pixels <= 96 ? 96 : pixels <= 192 ? 192 : 512;
    const key = `${initials(name)}@${size}`;
    let canvas = this.flags.get(key);
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      drawFlag(new CanvasPainter(ctx, this, 1), name, 0, 0, size);
      this.flags.set(key, canvas);
    }
    return canvas;
  }
  /** Flags drawn before the fonts came in are drawn again. */
  forgetFlags() {
    this.flags.clear();
  }
}

export class CanvasPainter implements Painter {
  private ctx: CanvasRenderingContext2D;
  private pictures: Pictures;
  private scale: number;
  constructor(ctx: CanvasRenderingContext2D, pictures: Pictures, scale: number) {
    this.ctx = ctx;
    this.pictures = pictures;
    this.scale = scale;
  }
  private ink({ fill, stroke, width = 1, dash }: Pen, path?: Path2D) {
    const { ctx } = this;
    if (fill) {
      ctx.fillStyle = fill;
      if (path) ctx.fill(path);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.setLineDash(dash ?? []);
      if (path) ctx.stroke(path);
    }
  }
  rect(x: number, y: number, w: number, h: number, pen: Pen) {
    this.ink(pen);
    if (pen.fill) this.ctx.fillRect(x, y, w, h);
    if (pen.stroke) this.ctx.strokeRect(x, y, w, h);
  }
  line(x1: number, y1: number, x2: number, y2: number, pen: Pen) {
    this.ink(pen);
    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);
    this.ctx.stroke();
  }
  shape(segments: Segment[], pen: Pen) {
    const path = new Path2D();
    for (const s of segments) {
      if (s[0] === 'M') path.moveTo(...s[1]);
      else if (s[0] === 'L') path.lineTo(...s[1]);
      else if (s[0] === 'C') path.bezierCurveTo(...s[1], ...s[2], ...s[3]);
      else path.closePath();
    }
    this.ink(pen, path);
  }
  text(value: string, x: number, y: number, face: Face, size: number, fill: string, align: 'left' | 'center' | 'right' = 'left') {
    const { ctx } = this;
    ctx.font = fonts[face](size);
    ctx.fillStyle = fill;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
  }
  photo(src: string, x: number, y: number, size: number): boolean {
    const image = this.pictures.get(src, size * this.scale);
    if (!image) return false;
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    this.ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, x, y, size, size);
    return true;
  }
  flag(name: string, x: number, y: number, size: number) {
    this.ctx.drawImage(this.pictures.flag(name, size * this.scale), x, y, size, size);
  }
  clip(points: Point[], inside: () => void) {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.clip();
    inside();
    ctx.restore();
  }
  fade(alpha: number, inside: () => void) {
    const { ctx } = this;
    const before = ctx.globalAlpha;
    ctx.globalAlpha = before * alpha;
    inside();
    ctx.globalAlpha = before;
  }
}
