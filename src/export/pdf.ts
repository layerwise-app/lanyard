import fontkit from '@pdf-lib/fontkit';
import {
  type PDFFont, type PDFImage, type PDFPage, type PDFOperator, PDFDocument, PDFName, appendBezierCurve, clip, closePath, endPath, fill, fillAndStroke, lineTo, moveTo, popGraphicsState,
  pushGraphicsState, rgb, setDashPattern, setFillingColor, setGraphicsState, setLineWidth, setStrokingColor, stroke
} from 'pdf-lib';
import { drawFlag } from '~/draw/flag';
import type { Painter, Pen, Point, Segment } from '~/draw/painter';
import { type Face, canDraw } from '~/draw/text';
import { initials } from '~/org/text';
import { type PageDrawing, drawPage } from './pages';

const files: Record<Face, string> = { display: '/fonts/special-gothic-expanded.ttf', body: '/fonts/special-gothic-400.ttf', strong: '/fonts/special-gothic-600.ttf' };

export type PdfImages = {
  /** JPEG bytes of a portrait, or null when it can't be read. */
  photo: (src: string) => Promise<Uint8Array | null>;
  /** PNG bytes of text in letters the fonts don't have, 4 times as large. */
  text: (value: string, face: Face, size: number, fill: string) => Promise<{ png: Uint8Array; w: number; h: number; base: number }>;
  font: (path: string) => Promise<ArrayBuffer>;
};

const color = (hex: string) => rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
const textKey = (value: string, face: Face, size: number, ink: string) => `${face}|${size.toFixed(2)}|${ink}|${value}`;

/** Walks through a drawing and only notes which pictures it needs. */
class Scout implements Painter {
  photos = new Set<string>();
  texts = new Map<string, [string, Face, number, string]>();
  rect() {}
  line() {}
  shape() {}
  text(value: string, _x: number, _y: number, face: Face, size: number, ink: string) {
    if (value && !canDraw(value, face)) this.texts.set(textKey(value, face, size, ink), [value, face, size, ink]);
  }
  photo(src: string) {
    this.photos.add(src);
    return true;
  }
  flag(name: string) {
    const letters = initials(name);
    if (!canDraw(letters, 'display')) drawFlag(this, name, 0, 0, 100);
  }
  clip(_points: Point[], inside: () => void) {
    inside();
  }
  fade(_alpha: number, inside: () => void) {
    inside();
  }
}

type Kit = { fonts: Record<Face, PDFFont>; photos: Map<string, PDFImage>; texts: Map<string, { image: PDFImage; w: number; h: number; base: number }> };

/** Draws straight into a PDF page: real text, sharp lines, 1 copy per photo. */
class PdfPainter implements Painter {
  private page: PDFPage;
  private kit: Kit;
  private s: number;
  private high: number;
  constructor(page: PDFPage, kit: Kit, scale: number) {
    this.page = page;
    this.kit = kit;
    this.s = scale;
    this.high = page.getHeight();
  }
  private y = (y: number) => this.high - y * this.s;
  private ink(path: PDFOperator[], { fill: ground, stroke: line, width = 1, dash }: Pen) {
    if (!ground && !line) return;
    this.page.pushOperators(
      pushGraphicsState(),
      ...(ground ? [setFillingColor(color(ground))] : []),
      ...(line ? [setStrokingColor(color(line)), setLineWidth(width * this.s), setDashPattern((dash ?? []).map((n) => n * this.s), 0)] : []),
      ...path,
      ground && line ? fillAndStroke() : ground ? fill() : stroke(),
      popGraphicsState()
    );
  }
  private path(segments: Segment[]): PDFOperator[] {
    const { s, y } = this;
    return segments.map((item) =>
      item[0] === 'M' ? moveTo(item[1][0] * s, y(item[1][1]))
      : item[0] === 'L' ? lineTo(item[1][0] * s, y(item[1][1]))
      : item[0] === 'C' ? appendBezierCurve(item[1][0] * s, y(item[1][1]), item[2][0] * s, y(item[2][1]), item[3][0] * s, y(item[3][1]))
      : closePath()
    );
  }
  rect(x: number, y: number, w: number, h: number, pen: Pen) {
    this.ink(this.path([['M', [x, y]], ['L', [x + w, y]], ['L', [x + w, y + h]], ['L', [x, y + h]], ['Z']]), pen);
  }
  line(x1: number, y1: number, x2: number, y2: number, pen: Pen) {
    this.ink(this.path([['M', [x1, y1]], ['L', [x2, y2]]]), { ...pen, fill: undefined });
  }
  shape(segments: Segment[], pen: Pen) {
    this.ink(this.path(segments), pen);
  }
  text(value: string, x: number, y: number, face: Face, size: number, ink: string, align: 'left' | 'center' | 'right' = 'left') {
    if (!value) return;
    const other = this.kit.texts.get(textKey(value, face, size, ink));
    const share = align === 'left' ? 0 : align === 'center' ? 0.5 : 1;
    if (other) {
      this.page.drawImage(other.image, { x: (x - other.w * share) * this.s, y: this.y(y + other.h - other.base), width: other.w * this.s, height: other.h * this.s });
      return;
    }
    const font = this.kit.fonts[face];
    const wide = font.widthOfTextAtSize(value, size);
    this.page.drawText(value, { x: (x - wide * share) * this.s, y: this.y(y), size: size * this.s, font, color: color(ink) });
  }
  photo(src: string, x: number, y: number, size: number) {
    const image = this.kit.photos.get(src);
    if (!image) return false;
    this.page.drawImage(image, { x: x * this.s, y: this.y(y + size), width: size * this.s, height: size * this.s });
    return true;
  }
  flag(name: string, x: number, y: number, size: number) {
    drawFlag(this, name, x, y, size);
  }
  clip(points: Point[], inside: () => void) {
    this.page.pushOperators(pushGraphicsState(), ...this.path([...points.map((point, i): Segment => [i ? 'L' : 'M', point]), ['Z']]), clip(), endPath());
    inside();
    this.page.pushOperators(popGraphicsState());
  }
  fade(alpha: number, inside: () => void) {
    const state = this.page.doc.context.obj({ Type: 'ExtGState', ca: alpha, CA: alpha });
    const name: PDFName = this.page.node.newExtGState('Fade', this.page.doc.context.register(state));
    this.page.pushOperators(pushGraphicsState(), setGraphicsState(name));
    inside();
    this.page.pushOperators(popGraphicsState());
  }
}

/** `paper` is the width of the page in points; 72 make an inch. */
export async function makePdf(pages: PageDrawing[], paper: number, title: string, images: PdfImages): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(title, { showInWindowTitleBar: true });
  doc.setCreator('Lanyard');
  doc.setLanguage('en-US');
  const scout = new Scout();
  for (const page of pages) drawPage(scout, page);
  const embed = async (face: Face) => doc.embedFont(await images.font(files[face]), { subset: true });
  const kit: Kit = { fonts: { display: await embed('display'), body: await embed('body'), strong: await embed('strong') }, photos: new Map(), texts: new Map() };
  for (const src of scout.photos) {
    const bytes = await images.photo(src);
    if (bytes) kit.photos.set(src, await doc.embedJpg(bytes));
  }
  for (const [key, [value, face, size, ink]] of scout.texts) {
    const { png, ...rest } = await images.text(value, face, size, ink);
    kit.texts.set(key, { image: await doc.embedPng(png), ...rest });
  }
  for (const page of pages) {
    const scale = paper / page.w;
    const sheet = doc.addPage([paper, page.h * scale]);
    drawPage(new PdfPainter(sheet, kit, scale), page);
  }
  return doc.save();
}
