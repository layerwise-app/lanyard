import { describe, expect, it } from 'vitest';
import { drawFlag } from '~/draw/flag';
import type { Painter, Pen, Point, Segment } from '~/draw/painter';
import { type View, doorBox, drawPlan, faceOf, lights, seats, toScreen } from '~/draw/plan';
import { type Box, type PlanLayout, fitPlan, layoutPlan } from '~/draw/plan-layout';
import { plate } from '~/draw/plate';
import { type Face, measure } from '~/draw/text';
import { frame, marginFor, phoneRatio, ratioFor, spacesFor, wholePlan } from '~/draw/view';
import { makePages } from '~/export/pages';
import { ask } from '~/org/ask';
import { chain } from '~/org/chain';
import { indexOf } from '~/org/query';
import { templates } from '~/org/templates';
import type { Chart } from '~/org/types';
import { sample } from '~/sample';
import { randomCompany } from './random';

type Word = Box & { value: string };

/** Keeps every word with the space it takes. */
class Recorder implements Painter {
  words: Word[] = [];
  shapes: Point[][] = [];
  /** Empty places are dashed squares. */
  dashed: Box[] = [];
  rect(x: number, y: number, w: number, h: number, pen: Pen) {
    if (pen.dash) this.dashed.push({ x, y, w, h });
  }
  line() {}
  shape(segments: Segment[], _pen: Pen) {
    this.shapes.push(segments.flatMap((item) => (item[0] === 'Z' ? [] : (item.slice(1) as Point[]))));
  }
  text(value: string, x: number, y: number, face: Face, size: number, _fill: string, align: 'left' | 'center' | 'right' = 'left') {
    const w = measure(value, face, size);
    this.words.push({ value, x: align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y: y - size * 0.72, w, h: size * 0.82 });
  }
  photo() {
    return true;
  }
  flag() {}
  clip(_points: Point[], inside: () => void) {
    inside();
  }
  fade(_alpha: number, inside: () => void) {
    inside();
  }
}
const hits = (a: Box, b: Box) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
const { chart } = sample('2026-12-29');

describe('words on the plan', () => {
  const companies: [string, Chart][] = [
    ['the sample', chart],
    ...templates.map((item): [string, Chart] => [item.slug, item.chart]),
    ...Array.from({ length: 40 }, (_, seed): [string, Chart] => [`random ${seed}`, randomCompany(seed)])
  ];
  it.each(companies)('never touch a door, a face, or each other: %s', (name, company) => {
    for (const ratio of [2.1, 1.35, 0.62]) {
      const layout = layoutPlan(company, ratio);
      const zooms = name.startsWith('random') ? [0.3, 0.7, 1.3, 2.4] : [0.2, 0.3, 0.4, 0.48, 0.55, 0.7, 0.9, 1.1, 1.13, 1.3, 1.6, 2, 2.5, 3.2];
      for (const k of zooms)
        for (const room of layout.rooms) {
          // 1 room at a time keeps this fast; rooms never overlap.
          const view = { k, x: 0, y: 0 };
          const p = new Recorder();
          drawPlan(p, company, { ...layout, rooms: [room], depts: [] }, view);
          const box = toScreen(room, view);
          const words = p.words.filter((word) => hits(word, box));
          const door = doorBox(room, box, k);
          const people = seats(room, view).filter((place) => place.spot.kind !== 'job').map(faceOf);
          const faces = [...p.dashed, ...people.map((face) => ({ x: face.x, y: face.y, w: face.size, h: face.size }))];
          words.forEach((word, i) => {
            const say = `${name}, ${room.name} at ${ratio}/${k}: “${word.value}”`;
            if (door) expect(hits(word, door), `${say} and the door`).toBe(false);
            for (const face of faces) expect(hits(word, face), `${say} and a face`).toBe(false);
            for (const other of words.slice(i + 1)) expect(hits(word, other), `${say} and “${other.value}”`).toBe(false);
          });
        }
    }
  });
  it('every template says which jobs it holds, at the size of the overview', () => {
    for (const { slug, chart: empty } of templates) {
      const layout = layoutPlan(empty, 2.1);
      const p = new Recorder();
      drawPlan(p, empty, layout, fitPlan(layout, 1000, 476));
      expect(p.words.filter((word) => word.value === 'Open'), slug).toEqual([]);
    }
  });
  it('an open job shows its title once', () => {
    const small = templates.find((item) => item.slug === 'small-company')!.chart;
    const p = new Recorder();
    drawPlan(p, small, layoutPlan(small, 1.9), { k: 1.2, x: 0, y: 0 });
    const jobs = Object.values(small.job);
    expect(p.words.filter((word) => word.value === 'Open job').length).toBeLessThanOrEqual(jobs.length);
  });
});

describe('signal flags', () => {
  it.each(['AR', 'AP', 'AN', 'AV', 'BA', 'BS', 'BN', 'AW', 'AM', 'BW', 'BM', 'AA', 'A', 'B'])('%s stays clear of the notch', (letters) => {
    const p = new Recorder();
    drawFlag(p, Array.from(letters).join(' '), 0, 0, 100);
    const [tail] = p.shapes;
    const tip = Math.min(...tail!.map((point) => point[0]).filter((x) => x > 50));
    expect(tip).toBe(90);
    for (const word of p.words) expect(word.x + word.w).toBeLessThan(tip - 7);
  });
});

describe('lit people on a phone', () => {
  const layouts = [0.5, 0.62, 0.78].map((ratio) => layoutPlan(chart, ratio));
  const questions = ['refund', 'broken radar', 'the winter schedule', 'a wedding on a boat', 'broken', 'safety'].map((q) => ask(chart, q).map((a) => a.id));
  const ways = [['milo', 'tilda'], ['marisol', 'keiko'], ['wes', 'arlo']].map(([a, b]) => [a!, ...chain(chart, a!, b!)!.map((step) => step.to)]);
  it('are all in view, and no name covers a face or a name', () => {
    for (const layout of layouts)
      for (const [w, h] of [[390, 170], [356, 150], [390, 260]] as const)
        for (const [ids, way] of [...questions.map((q) => [q, false] as const), ...ways.map((q) => [q, true] as const)]) {
          expect(ids.length).toBeGreaterThan(0);
          const view = frame(layout, ids, w, h, fitPlan(layout, w, h, 6).k * 0.8)!;
          const placed = drawPlan(new Recorder(), chart, layout, view, { screen: { w, h }, lit: ids, way: way ? ids : undefined, dark: 1 });
          const found = lights(ids, placed, { w, h }, indexOf(chart).nameOf, way, { x: w - 60, y: 0, w: 60, h: 142 });
          expect(found).toHaveLength(ids.length);
          for (const { id, face, label } of found) {
            const say = `${id} of ${ids} in ${w}x${h}`;
            expect(face.x >= 0 && face.y >= 0 && face.x + face.w <= w - 48 && face.y + face.h <= h, say).toBe(true);
            for (const other of found) {
              if (label) expect(hits(label.box, other.face), say).toBe(false);
              if (label && other !== found.find((item) => item.id === id) && other.label) expect(hits(label.box, other.label.box), say).toBe(false);
            }
          }
          expect(found.filter((item) => item.label).length).toBeGreaterThanOrEqual(Math.min(2, ids.length));
        }
  });
});

describe('who to ask when somebody is away', () => {
  it('puts the person who covers first and the person on leave below', () => {
    const answers = ask(chart, 'refund', 8, '2026-12-29');
    const { cover, until } = chart.person.marisol!.leave!;
    expect(answers[0]!.id).toBe(cover);
    expect(answers[0]!.reason).toContain('Covers for Marisol Aguirre');
    expect(answers.at(-1)!.id).toBe('marisol');
    expect(answers.at(-1)!.reason).toContain('back on February 7, 2027');
    expect(new Set(answers.map((item) => item.id)).size).toBe(answers.length);
    // Back at work, back on top.
    expect(ask(chart, 'refund', 8, until)[0]!.id).toBe('marisol');
  });
});

it('people read curly quotes and apostrophes', () => {
  const texts = Object.values(chart).flatMap((records) => Object.values(records as Record<string, object>)).map((item) => JSON.stringify(Object.values(item)).replace(/\\?"(?=[,\]:}])|(?<=[[,:{])"/g, ''));
  for (const text of texts) expect(text).not.toMatch(/['"]/);
});

describe('every room shows its whole name', () => {
  const companies: [string, Chart][] = [['the sample', chart], ...templates.map((item): [string, Chart] => [item.slug, item.chart])];
  /** The rooms whose name isn't drawn whole, or is broken inside a word, or is too small to read. */
  const unnamed = (company: Chart, layout: PlanLayout, view: View) => {
    const p = new Recorder();
    drawPlan(p, company, layout, view);
    return layout.rooms.filter((room) => {
      const box = toScreen(room, view);
      const head = plate(room, box.w, box.h, view.k);
      const words = p.words.filter((word) => word.x > box.x && word.y > box.y && word.x + word.w < box.x + box.w && word.y + word.h < box.y + box.h).map((word) => word.value);
      return head.size < 7 || head.lines.join(' ') !== room.name || !head.lines.every((text) => words.includes(text));
    }).map((room) => room.name);
  };
  // The home page gives the plan the least height, the full-size page the most.
  const widths = [356, 360, 375, 390, 414, 430, 480, 499, 500, 560, 640, 699, 700, 768, 820, 900, 1023, 1024, 1100, 1180, 1280, 1366, 1440, 1536, 1600, 1728, 1920];
  it.each(companies)('in the window, from 356 to 1920 px: %s', (_, company) => {
    for (const w of widths)
      for (const h of w < 700 ? [336, 440, 560, 720] : [418, 446, 520, 640, 800, 960]) {
        const layout = layoutPlan(company, ratioFor(w, h), undefined, spacesFor(w, h));
        const stage = { w, h };
        const whole = wholePlan(layout, w, h, stage);
        for (const more of [1, 1.3, 1.8, 2.6, 4]) expect(unnamed(company, layout, { ...whole, k: whole.k * more }), `${w} x ${h}, zoom x${more}`).toEqual([]);
        // With a panel open beside the plan, or below it.
        const open = w >= 1024 ? { w: w - 368, h } : { w, h: Math.floor(h * 0.44) };
        expect(unnamed(company, layout, wholePlan(layout, open.w, open.h, stage)), `${w} x ${h} with a panel`).toEqual([]);
      }
  });
  it('in companies of any size, on any screen', () => {
    for (const size of [30, 120, 300, 1000]) {
      const company = randomCompany(size, size);
      for (const [w, h] of [[356, 392], [390, 618], [768, 852], [1280, 584], [1920, 944]] as const) {
        const layout = layoutPlan(company, ratioFor(w, h), undefined, spacesFor(w, h));
        for (const [ow, oh] of [[w, h], w >= 1024 ? [w - 368, h] : [w, h * 0.44]] as const) {
          const view = wholePlan(layout, ow, oh, { w, h });
          expect(unnamed(company, layout, view), `${size} people, ${ow} x ${oh}`).toEqual([]);
        }
      }
    }
  });
  it.each(companies)('in still pictures: %s', (_, company) => {
    for (const [ratio, from, to] of [[phoneRatio, 320, 640], [1.35, 480, 1240], [1.6, 480, 1240], [1.7, 540, 1240], [1.9, 640, 1920], [2.1, 540, 1920]] as const)
      for (let w = from; w <= to; w += 40) {
        const space = { w, h: w / ratio, margin: marginFor(w) };
        const layout = layoutPlan(company, ratio, undefined, [space]);
        expect(unnamed(company, layout, fitPlan(layout, space.w, space.h, space.margin)), `${w} wide, shape ${ratio}`).toEqual([]);
      }
  });
  it.each([...companies, ...Array.from({ length: 20 }, (_, seed): [string, Chart] => [`random ${seed}`, randomCompany(seed)])])('on every exported page: %s', (_, company) => {
    for (const aspect of [16 / 9, 11 / 8.5, 17 / 11, 16 / 10])
      for (const several of [true, false])
        for (const page of makePages({ chart: company, mode: 'plan', teamId: '', several, aspect, note: '' }))
          expect(unnamed(page.chart, page.plan!, page.view), page.title).toEqual([]);
  });
});

it('no lit person and no name tag covers the name of a room', () => {
  const tags = (layout: PlanLayout, view: View, w: number, h: number, ids: string[], way: boolean) => {
    const p = new Recorder();
    drawPlan(p, chart, layout, view, { screen: { w, h }, lit: ids, way: way ? ids : undefined, dark: 1, drawn: 1 });
    // Room names are drawn once in daylight and once in the dark, before the tags.
    const names = new Set(ids.flatMap((id) => [indexOf(chart).nameOf(id), indexOf(chart).nameOf(id).split(' ')[0]!]));
    const all = p.words.filter((word) => names.has(word.value) && word.h > 9);
    return layout.rooms.flatMap((room) => {
      const box = toScreen(room, view);
      const head = plate(room, box.w, box.h, view.k);
      const title = { x: box.x + 12 * view.k, y: box.y + 12 * view.k, w: Math.max(...head.lines.map((text) => measure(text, head.face, head.size))), h: head.lines.length * head.size * 1.1 };
      return all.filter((word) => hits(word, title)).map((word) => `${word.value} over ${room.name}`);
    });
  };
  for (const [w, h] of [[320, 410], [380, 487], [600, 353], [1100, 647]] as const) {
    const space = { w, h, margin: marginFor(w) };
    const layout = layoutPlan(chart, w / h, undefined, [space]);
    const ends = ['milo', ...chain(chart, 'milo', 'tilda')!.map((step) => step.to)];
    for (const [ids, way] of [[ends, true], [ask(chart, 'the winter schedule').map((answer) => answer.id), false]] as const)
      expect(tags(layout, fitPlan(layout, w, h, space.margin), w, h, ids, way), `${w} x ${h}`).toEqual([]);
  }
});
