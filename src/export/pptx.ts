import PptxGenJS from 'pptxgenjs';
import type { Painter, Pen, Segment } from '~/draw/painter';
import { drawShip, faceOf, floors, seats, tagOf } from '~/draw/plan';
import { plate } from '~/draw/plate';
import { nodeBox, nodeText } from '~/draw/tree';
import { nodeH, nodeW } from '~/draw/tree-layout';
import { config } from '~/lanyard.config';
import { indexOf } from '~/org/query';
import type { PageDrawing } from './pages';

const { navy, white, slate, fog, line: quiet } = config.colors;
const hex = (color: string) => color.slice(1).toUpperCase();
const wide = 13.333;

/** Slides with real shapes: every room, box, and name can be moved and
 * rewritten in PowerPoint. `face` gives a portrait or a flag as a data URL. */
export async function makeSlides(pages: PageDrawing[], title: string, face: (id: string) => Promise<string>): Promise<Blob> {
  const deck = new PptxGenJS();
  deck.defineLayout({ name: 'LANYARD', width: wide, height: 7.5 });
  deck.layout = 'LANYARD';
  deck.title = title;
  deck.company = title;
  deck.theme = { headFontFace: config.fonts.slides, bodyFontFace: config.fonts.slides };
  for (const page of pages) {
    const slide = deck.addSlide();
    const s = wide / page.w;
    const pt = (size: number) => Math.max(1, Math.round(size * s * 72 * 10) / 10);
    const font = { fontFace: config.fonts.slides, margin: 0 };
    slide.background = { color: hex(page.plan ? fog : white) };
    slide.addShape('rect', { x: 0, y: 0, w: wide, h: page.head * s, fill: { color: hex(navy) }, objectName: 'Title bar' });
    slide.addText(page.title, { ...font, x: 0.25, y: 0, w: 7.4, h: page.head * s, fontSize: 22, bold: true, color: 'FFFFFF', valign: 'middle', fit: 'shrink', objectName: 'Title' });
    slide.addText([{ text: page.sub, options: { bold: true, breakLine: true } }, { text: [page.note, page.number].filter(Boolean).join('  |  ') }], { ...font, x: 7.8, y: 0, w: wide - 8.05, h: page.head * s, fontSize: 11, color: 'FFFFFF', align: 'right', valign: 'middle', objectName: 'Details' });
    const { chart, view } = page;
    const index = indexOf(chart);
    const picture = async (id: string, x: number, y: number, size: number, ink: string) => {
      const name = index.nameOf(id);
      if (chart.person[id]) slide.addImage({ data: await face(id), x: x * s, y: y * s, w: size * s, h: size * s, altText: `${name}`, objectName: `${name}, picture` });
      else slide.addShape('rect', { x: x * s, y: y * s, w: size * s, h: size * s, line: { color: hex(ink), width: 0.75, dashType: 'dash' }, objectName: `${name}, open` });
    };
    if (page.tree) {
      for (const spar of page.tree.spars)
        slide.addShape('rect', { x: (spar.x * view.k + view.x) * s, y: (spar.y * view.k + view.y) * s, w: Math.max(0.008, spar.w * view.k * s), h: Math.max(0.008, spar.h * view.k * s), fill: { color: hex(navy) }, objectName: 'Line' });
      for (const node of page.tree.nodes) {
        const b = nodeBox(node, view);
        const z = b.w / nodeW;
        const floor = node.reports ? (node.floor === 'white' ? 'navy' : node.floor) : 'white';
        const f = floors[floor];
        const name = chart.person[node.id]?.name ?? 'Open job';
        const inset = (b.h + 2 * z) * s;
        const lines = nodeText(name, index.titleOf(node.id), nodeW - (nodeH - 14) - 21, node.more ? `${node.more} more below` : '');
        slide.addText(
          // The same line breaks as on screen; Arial is narrower than the names' font.
          lines.map((item, i) => ({
            text: item.text,
            options: { bold: item.face !== 'body', fontSize: pt(item.size * z * 0.94), color: hex(item.face === 'body' ? (floor === 'white' ? slate : f.quiet) : f.ink), breakLine: i < lines.length - 1 }
          })),
          {
            shape: 'rect', x: b.x * s, y: b.y * s, w: b.w * s, h: b.h * s, fontFace: config.fonts.slides, valign: 'middle', align: 'left', wrap: true, fit: 'shrink',
            // Left, right, bottom, top: the order this library writes them in.
            margin: [inset * 72, 2, 1, 1],
            fill: { color: hex(f.ground) }, line: { color: hex(floor === 'white' ? quiet : f.ground), width: 0.5 }, objectName: name
          }
        );
        const pad = 7 * z;
        await picture(node.id, b.x + pad, b.y + pad, b.h - pad * 2, f.ink);
      }
    }
    if (page.plan) {
      drawShip(new Shapes(slide, s, pt), page.plan, view);
      for (const room of page.plan.rooms) {
        const f = floors[room.floor];
        const x = room.x * view.k + view.x;
        const y = room.y * view.k + view.y;
        slide.addText(room.name, {
          shape: 'rect', x: x * s, y: y * s, w: room.w * view.k * s, h: room.h * view.k * s, fill: { color: hex(f.ground) }, ...(room.floor === 'navy' && { line: { color: hex(white), width: 0.75 } }),
          fontFace: config.fonts.slides, fontSize: pt(plate(room, room.w * view.k, room.h * view.k, view.k).size * 0.86), bold: true, color: hex(f.ink), align: 'left', valign: 'top', margin: [12 * view.k * s * 72, 4, 4, 9 * view.k * s * 72], objectName: `Room: ${room.name}`
        });
        for (const place of seats(room, view)) {
          if (place.spot.kind === 'left') continue;
          const id = place.spot.id;
          const at = faceOf(place);
          await picture(id, at.x, at.y, at.size, f.ink);
          const second = place.spot.kind === 'second';
          const seat = second ? (index.seatsOf.get(id) ?? []).find((item) => !item.main && chart.role[item.roleId]?.teamId === room.teamId) : undefined;
          const role = seat ? (chart.role[seat.roleId]?.title ?? '') : index.titleOf(id);
          const tag = tagOf(chart, index, place.spot);
          slide.addText(
            [
              { text: chart.person[id]?.name ?? role, options: { bold: true, fontSize: pt(11), breakLine: true } },
              { text: chart.person[id] ? `${role}${tag ? ` (${tag})` : ''}` : 'Open job', options: { fontSize: pt(9.8), color: hex(f.quiet) } }
            ],
            { ...font, x: at.x * s, y: (at.y + at.size + 6) * s, w: (place.w * 0.97) * s, h: Math.max(0.1, (place.h - at.size - 6) * s), color: hex(f.ink), valign: 'top', align: 'left', fit: 'shrink', objectName: chart.person[id]?.name ?? `Open: ${role}` }
          );
        }
      }
    }
  }
  return (await deck.write({ outputType: 'blob' })) as Blob;
}

/** Hull, passage, and measures as PowerPoint shapes. */
class Shapes implements Painter {
  private slide: PptxGenJS.Slide;
  private s: number;
  private pt: (size: number) => number;
  constructor(slide: PptxGenJS.Slide, s: number, pt: (size: number) => number) {
    this.slide = slide;
    this.s = s;
    this.pt = pt;
  }
  private pen({ fill, stroke, width = 1, dash }: Pen) {
    return { ...(fill && { fill: { color: hex(fill) } }), ...(stroke && { line: { color: hex(stroke), width: this.pt(width), ...(dash && { dashType: 'dash' as const }) } }) };
  }
  rect(x: number, y: number, w: number, h: number, pen: Pen) {
    const { s } = this;
    this.slide.addShape('rect', { x: x * s, y: y * s, w: w * s, h: h * s, ...this.pen(pen), objectName: 'Deck' });
  }
  line(x1: number, y1: number, x2: number, y2: number, pen: Pen) {
    const { s } = this;
    this.slide.addShape('line', { x: Math.min(x1, x2) * s, y: Math.min(y1, y2) * s, w: Math.abs(x2 - x1) * s, h: Math.abs(y2 - y1) * s, flipV: (x2 - x1) * (y2 - y1) < 0, ...this.pen(pen), objectName: 'Drawing line' });
  }
  shape(segments: Segment[], pen: Pen) {
    const { s } = this;
    const all = segments.flatMap((item) => (item[0] === 'Z' ? [] : (item.slice(1) as [number, number][])));
    const x = Math.min(...all.map((p) => p[0]));
    const y = Math.min(...all.map((p) => p[1]));
    const w = Math.max(...all.map((p) => p[0])) - x;
    const h = Math.max(...all.map((p) => p[1])) - y;
    const at = (p: [number, number]) => ({ x: (p[0] - x) * s, y: (p[1] - y) * s });
    const points = segments.map((item) => {
      if (item[0] === 'Z') return { close: true as const };
      if (item[0] === 'C') {
        const [a, b, c] = [at(item[1]), at(item[2]), at(item[3])];
        return { ...c, curve: { type: 'cubic' as const, x1: a.x, y1: a.y, x2: b.x, y2: b.y } };
      }
      return { ...at(item[1]), ...(item[0] === 'M' && { moveTo: true }) };
    });
    this.slide.addShape('custGeom' as PptxGenJS.SHAPE_NAME, { x: x * s, y: y * s, w: w * s, h: h * s, points, ...this.pen(pen), objectName: 'Hull' } as PptxGenJS.ShapeProps);
  }
  text(value: string, x: number, y: number, _face: string, size: number, fill: string, align: 'left' | 'center' | 'right' = 'left') {
    const { s } = this;
    const w = size * 4;
    this.slide.addText(value, { x: (align === 'center' ? x - w / 2 : x) * s, y: (y - size) * s, w: w * s, h: size * 1.3 * s, fontFace: config.fonts.slides, fontSize: this.pt(size), color: hex(fill), align, margin: 0, objectName: 'Measure' });
  }
  photo() {
    return false;
  }
  flag() {}
  clip(_points: unknown, inside: () => void) {
    inside();
  }
  fade(_alpha: number, inside: () => void) {
    inside();
  }
}
