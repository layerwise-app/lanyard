import { config } from '~/lanyard.config';
import { escapeHtml } from '~/org/text';
import { drawFlag } from './flag';
import { type Painter, type Pen, type Point, type Segment, photoUrl } from './painter';

const n = (value: number) => String(Math.round(value * 100) / 100);

export const pathData = (segments: Segment[]): string =>
  segments
    .map((segment) =>
      segment[0] === 'Z'
        ? 'Z'
        : segment[0] + (segment.slice(1) as Point[]).map(([x, y]) => `${n(x)} ${n(y)}`).join(' ')
    )
    .join('');

const families = {
  display: `'${config.fonts.display}',sans-serif`,
  body: `'${config.fonts.body}',sans-serif`,
  strong: `'${config.fonts.body}',sans-serif`
};

/** Collects marks as SVG text. Every name goes through escapeHtml. */
export class SvgPainter implements Painter {
  private out: string[] = [];
  private flags = new Map<string, string>();
  private defs: string[] = [];
  private photos: Map<string, string> | null;
  private base: string;
  private prefix: string;

  /** `photos` maps portraits to data URLs for a file that stands alone. */
  constructor(options: { photos?: Map<string, string>; base?: string; prefix?: string } = {}) {
    this.photos = options.photos ?? null;
    this.base = options.base ?? '/api/photo';
    this.prefix = options.prefix ?? 'f';
  }

  private pen({ fill, stroke, width = 1, dash }: Pen): string {
    return `fill="${fill ?? 'none'}"${stroke ? ` stroke="${stroke}" stroke-width="${n(width)}"${dash ? ` stroke-dasharray="${dash.map(n).join(' ')}"` : ''}` : ''}`;
  }
  rect(x: number, y: number, w: number, h: number, pen: Pen) {
    this.out.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(Math.max(0, w))}" height="${n(Math.max(0, h))}" ${this.pen(pen)}/>`);
  }
  line(x1: number, y1: number, x2: number, y2: number, pen: Pen) {
    this.out.push(`<path d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" ${this.pen(pen)}/>`);
  }
  shape(segments: Segment[], pen: Pen) {
    this.out.push(`<path d="${pathData(segments)}" ${this.pen(pen)}/>`);
  }
  text(value: string, x: number, y: number, face: keyof typeof families, size: number, fill: string, align: 'left' | 'center' | 'right' = 'left') {
    const anchor = align === 'left' ? '' : ` text-anchor="${align === 'center' ? 'middle' : 'end'}"`;
    this.out.push(
      `<text x="${n(x)}" y="${n(y)}" font-family="${families[face]}" font-size="${n(size)}"${face === 'strong' ? ' font-weight="600"' : ''} fill="${fill}"${anchor}>${escapeHtml(value)}</text>`
    );
  }
  photo(src: string, x: number, y: number, size: number): boolean {
    const href = this.photos ? this.photos.get(src) : photoUrl(src, 96, this.base);
    if (!href) return false;
    this.out.push(`<image href="${escapeHtml(href)}" x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}" preserveAspectRatio="xMidYMid slice"/>`);
    return true;
  }
  flag(name: string, x: number, y: number, size: number) {
    // 1 drawing per flag, reused, keeps a big chart's file small.
    let id = this.flags.get(name);
    if (!id) {
      id = `${this.prefix}${this.flags.size}`;
      this.flags.set(name, id);
      const inner = new SvgPainter({ prefix: `${id}c` });
      drawFlag(inner, name, 0, 0, 100);
      this.defs.push(...inner.defs, `<symbol id="${id}" viewBox="0 0 100 100">${inner.out.join('')}</symbol>`);
    }
    this.out.push(`<use href="#${id}" x="${n(x)}" y="${n(y)}" width="${n(size)}" height="${n(size)}"/>`);
  }
  clip(points: Point[], inside: () => void) {
    const id = `${this.prefix}p${this.defs.length}`;
    this.defs.push(`<clipPath id="${id}"><path d="M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z"/></clipPath>`);
    this.out.push(`<g clip-path="url(#${id})">`);
    inside();
    this.out.push('</g>');
  }
  fade(alpha: number, inside: () => void) {
    this.out.push(`<g opacity="${n(alpha)}">`);
    inside();
    this.out.push('</g>');
  }
  /** Marks only, for placing inside an <svg> element. */
  body(): string {
    return `${this.defs.length ? `<defs>${this.defs.join('')}</defs>` : ''}${this.out.join('')}`;
  }
  file(w: number, h: number, title: string, css = ''): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}" role="img" aria-label="${escapeHtml(title)}"><title>${escapeHtml(title)}</title>${css ? `<style>${css}</style>` : ''}${this.body()}</svg>`;
  }
}
