import { config } from '~/lanyard.config';
import { sayDay } from '~/org/dates';
import { type Index, indexOf } from '~/org/query';
import { firstName, plural } from '~/org/text';
import type { Chart, Floor } from '~/org/types';
import { drawFlag } from './flag';
import { type Painter, type Point, type Segment } from './painter';
import { type Box, type PlanLayout, type Room, type Spot, cellH, cellW } from './plan-layout';
import { fit, measure, wrap } from './text';

const { navy, white, yellow, red, slate, line } = config.colors;

export const floors: Record<Floor, { ground: string; ink: string; quiet: string; mark: string }> = {
  white: { ground: white, ink: navy, quiet: slate, mark: red },
  yellow: { ground: yellow, ink: navy, quiet: navy, mark: red },
  red: { ground: red, ink: white, quiet: white, mark: yellow },
  navy: { ground: navy, ink: white, quiet: '#c9d2e0', mark: yellow }
};

/** Where the world sits on the screen: screen = world * k + (x, y). */
export type View = { k: number; x: number; y: number };

export type PlanState = {
  hover?: string;
  /** Chosen person or open job. */
  chosen?: string;
  chosenTeam?: string;
  /** Lights out for everyone but these. `dark` runs from 0 to 1. */
  lit?: string[];
  dark?: number;
  /** A way between people, drawn as a line. `drawn` runs from 0 to 1. */
  way?: string[];
  drawn?: number;
  /** A what-if sheet: people who moved, and how solid the sheet is. */
  moved?: Set<string>;
  sheet?: number;
  /** The team a dragged person would land in. */
  target?: string;
  /** Hide this person while they are being dragged. */
  lifted?: string;
  photoBase?: string;
  /** Skip what isn't on screen. */
  screen?: { w: number; h: number };
  /** Buttons lie over this corner, so no name goes there. */
  avoid?: Box;
  still?: boolean;
};

/** `step` is the distance to the next place in the row. */
export type Placed = Box & { spot: Spot; room: Room; step: number };

export const toScreen = (box: Box, view: View): Box => ({
  x: box.x * view.k + view.x,
  y: box.y * view.k + view.y,
  w: box.w * view.k,
  h: box.h * view.k
});

type Plate = { lines: string[]; size: number; face: 'display' | 'strong'; h: number; cut: boolean };
const plates = new Map<string, Plate>();

/** The name plate of a room at this zoom. Empty when the room is too small. */
export function plate(room: Pick<Room, 'name' | 'door'>, w: number, h: number, k: number): Plate {
  const key = `${room.name}|${room.door}|${Math.round(w)}|${Math.round(h)}|${Math.round(k * 200)}`;
  let out = plates.get(key);
  if (out) return out;
  out = { lines: [], size: 0, face: 'display', h: 0, cut: true };
  const big = Math.min(30, Math.max(11, 25 * k));
  // Clear of the right wall, or of a door in the top wall.
  const inner = w - 12 * k - (room.door === 'top' && doorSize * k >= 5 ? (doorSize + 14) * k + 4 : Math.min(12, Math.max(3, 12 * k)));
  const tries: ['display' | 'strong', number][] = [
    ['display', big], ['display', big * 0.88], ['display', big * 0.76], ['display', 10], ['display', 9],
    ['strong', 11.5], ['strong', 10.5], ['strong', 9.5]
  ];
  for (const [face, size] of tries) {
    if (size < 9 || inner < 30) continue;
    const made = wrap(room.name, face, size, inner, 3);
    const broken = made.lines.some((l, i) => i < made.lines.length - 1 && l.endsWith('-') && !room.name.includes(l));
    const tall = made.lines.length * size * 1.1;
    if (made.cut || broken || tall > h * 0.55) continue;
    out = { lines: made.lines, size, face, h: tall + Math.max(4, 10 * Math.min(1, k)), cut: false };
    break;
  }
  if (plates.size > 4000) plates.clear();
  plates.set(key, out);
  return out;
}

const doorSize = 34;
/** The square a door swings through, or null while it is too small to draw. */
export function doorBox(room: Pick<Room, 'door'>, box: Box, k: number): Box | null {
  const size = doorSize * k;
  if (size < 5) return null;
  const { door } = room;
  return {
    x: door === 'left' ? box.x : box.x + box.w - size - (door === 'right' ? 0 : 14 * k),
    y: door === 'top' ? box.y : box.y + box.h - size - (door === 'bottom' ? 0 : 6 * k),
    w: size,
    h: size
  };
}

const meets = (a: Box, b: Box, gap = 0) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Where everyone in a room sits, on the screen. Drawing, clicking, and the
 * keyboard all ask here. Nobody sits where the door swings. */
export function seats(room: Room, view: View): Placed[] {
  const box = toScreen(room, view);
  const inset = 12 * view.k;
  const head = plate(room, box.w, box.h, view.k);
  const top = box.y + inset + head.h;
  const end = box.y + box.h - inset;
  const out = seatGrid(room, box, view, top, end);
  const door = doorBox(room, box, view.k);
  if (!door || !out.some((place) => meets(place, door, 3))) return out;
  return room.door === 'top' ? seatGrid(room, box, view, Math.max(top, door.y + door.h + 3), end) : seatGrid(room, box, view, top, Math.min(end, door.y - 3));
}

function seatGrid(room: Room, box: Box, view: View, top: number, end: number): Placed[] {
  const inset = 12 * view.k;
  const w = box.w - inset * 2;
  const h = Math.max(1, end - top);
  const n = Math.max(1, room.spots.length);
  // The plate takes more of a small room, so the best grid can change with it.
  let { cols, rows } = room;
  let size = Math.min(w / (cols * cellW), h / (rows * cellH));
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const s = Math.min(w / (c * cellW), h / (r * cellH));
    if (s > size * 1.08) [cols, rows, size] = [c, r, s];
  }
  size = Math.min(size, view.k * 1.5);
  const cw = size * cellW;
  const ch = size * cellH;
  // Spare width is shared out, up to a point, so rooms don't look half empty.
  const stepX = Math.min(cw * 1.3, w / cols);
  const stepY = Math.min(ch * 1.18, h / rows);
  return room.spots.map((spot, i) => ({
    spot,
    room,
    x: box.x + inset + (i % cols) * stepX,
    y: top + Math.floor(i / cols) * stepY,
    w: cw,
    h: ch,
    step: stepX
  }));
}

export function hullPath(layout: PlanLayout, view: View, grow = 0): Segment[] {
  const { body, bow, tall } = layout;
  const m = 14 + grow;
  const at = (x: number, y: number): Point => [x * view.k + view.x, y * view.k + view.y];
  if (tall) {
    const l = body.x - m;
    const r = body.x + body.w + m;
    const b = body.y + body.h + m;
    const mid = body.x + body.w / 2;
    const tip = body.y - bow - grow;
    return [
      ['M', at(l, body.y)],
      ['C', at(l, body.y - bow * 0.5), at(mid - body.w * 0.2, tip + bow * 0.1), at(mid, tip)],
      ['C', at(mid + body.w * 0.2, tip + bow * 0.1), at(r, body.y - bow * 0.5), at(r, body.y)],
      ['L', at(r, b - 40)],
      ['C', at(r, b - 12), at(r - 30, b), at(r - 70, b)],
      ['L', at(l + 70, b)],
      ['C', at(l + 30, b), at(l, b - 12), at(l, b - 40)],
      ['Z']
    ];
  }
  const t = body.y - m;
  const b = body.y + body.h + m;
  const l = body.x - m;
  const r = body.x + body.w;
  const mid = body.y + body.h / 2;
  const tip = r + bow + grow;
  return [
    ['M', at(l + 40, t)],
    ['L', at(r, t)],
    ['C', at(r + bow * 0.5, t), at(tip - bow * 0.1, mid - body.h * 0.2), at(tip, mid)],
    ['C', at(tip - bow * 0.1, mid + body.h * 0.2), at(r + bow * 0.5, b), at(r, b)],
    ['L', at(l + 40, b)],
    ['C', at(l + 12, b), at(l, b - 30), at(l, b - 70)],
    ['L', at(l, t + 70)],
    ['C', at(l, t + 30), at(l + 12, t), at(l + 40, t)],
    ['Z']
  ];
}

export function drawPlan(p: Painter, chart: Chart, layout: PlanLayout, view: View, state: PlanState = {}) {
  const index = indexOf(chart);
  const { k } = view;
  const seen = (box: Box) =>
    !state.screen || (box.x < state.screen.w && box.y < state.screen.h && box.x + box.w > 0 && box.y + box.h > 0);

  drawShip(p, layout, view);

  const placed = new Map<string, Placed>();
  const small: Room[] = [];
  for (const room of layout.rooms) {
    const box = toScreen(room, view);
    if (!seen(box) && !state.way && !state.moved) continue;
    const f = floors[room.floor];
    const target = state.target === room.teamId;
    p.rect(box.x, box.y, box.w, box.h, {
      fill: target ? yellow : f.ground,
      ...(room.floor === 'navy' && !target && { stroke: white, width: Math.max(0.75, 1.6 * k) })
    });
    const ink = target ? navy : f.ink;
    drawDoor(p, room, box, k, target ? yellow : f.ground, ink, layout.tall);
    const head = plate(room, box.w, box.h, k);
    if (!head.lines.length) small.push(room);
    const left = box.x + 12 * k;
    head.lines.forEach((text, i) =>
      p.text(text, left, box.y + 12 * k + head.size * (0.86 + i * 1.1), head.face, head.size, ink)
    );
    if (state.chosenTeam === room.teamId) {
      const t = Math.max(3, 5 * k);
      p.rect(box.x + t / 2, box.y + t / 2, box.w - t, box.h - t, { stroke: room.floor === 'red' ? yellow : red, width: t });
    }
    const places = seats(room, view);
    // Empty places in 1 room are 1 size, whatever their titles take.
    const under = Math.max(17, ...places.map((place) => (chart.job[place.spot.id] && place.w >= 46 && place.w < 112 ? underJob(jobLabel(chart.job[place.spot.id]!.title, nameSpace(place))) : 0)));
    for (const place of places) {
      const known = placed.get(place.spot.id);
      if (!known || known.spot.kind === 'second' || known.spot.kind === 'left')
        if (place.spot.kind !== 'left' || !known) placed.set(place.spot.id, place);
      if (!seen(place) || state.lifted === place.spot.id) continue;
      drawSpot(p, chart, index, { ...place, under }, target ? 'yellow' : room.floor, state);
    }
    if (!room.spots.length && box.w > 70 && box.h - head.h > 30) {
      const door = doorBox(room, box, k);
      const note = { x: left, y: box.y + 12 * k + head.h + 3, w: measure('Nobody here yet', 'body', 12), h: 14 };
      if (note.x + note.w < box.x + box.w && !(door && meets(note, door))) p.text('Nobody here yet', left, note.y + 11, 'body', 12, target ? navy : f.quiet);
    }
  }
  labelDepts(p, layout, view, small);

  if (state.sheet) drawSheet(p, chart, index, layout, view, state, placed);
  if (state.dark) drawDark(p, chart, index, layout, view, state, placed);
  return placed;
}

/** The hull, its bow, the passage, and the measures: all but the rooms. */
export function drawShip(p: Painter, layout: PlanLayout, view: View) {
  const { k } = view;
  drawing(p, layout, view);
  p.shape(hullPath(layout, view), { fill: navy });
  drawBow(p, layout, view);
  if (layout.passage) {
    const lane = toScreen(layout.passage, view);
    const inset = 9 * k;
    const box = layout.tall
      ? { ...lane, x: lane.x + inset, w: lane.w - inset * 2 }
      : { ...lane, y: lane.y + inset, h: lane.h - inset * 2 };
    p.rect(box.x, box.y, box.w, box.h, { fill: white });
    const pen = { stroke: line, width: Math.max(0.5, k), dash: [10 * k, 6 * k] };
    if (layout.tall) p.line(box.x + box.w / 2, box.y, box.x + box.w / 2, box.y + box.h, pen);
    else p.line(box.x, box.y + box.h / 2, box.x + box.w, box.y + box.h / 2, pen);
  }
}

/** The thin lines of the drawing itself: center line, frames, and measures. */
function drawing(p: Painter, layout: PlanLayout, view: View) {
  const { body, bow, tall, w, h } = layout;
  const { k } = view;
  const pen = { stroke: navy, width: 0.75 };
  const step = 200;
  if (tall) {
    const mid = body.x + body.w / 2;
    p.line(mid * k + view.x, (-60) * k + view.y, mid * k + view.x, (h + 70) * k + view.y, { ...pen, dash: [14, 4, 2, 4] });
    const x = (body.x + body.w + 46) * k + view.x;
    p.line(x, body.y * k + view.y, x, (body.y + body.h) * k + view.y, pen);
    for (let y = 0, i = 0; y <= body.h; y += step, i++) {
      const sy = (body.y + body.h - y) * k + view.y;
      p.line(x - 4, sy, x + 4, sy, pen);
      if (step * k > 30 && i % 2 === 0) p.text(String(i * 2), x + 7, sy + 3, 'body', 9, slate);
    }
    return;
  }
  const mid = body.y + body.h / 2;
  p.line(-70 * k + view.x, mid * k + view.y, (w + 70) * k + view.x, mid * k + view.y, { ...pen, dash: [14, 4, 2, 4] });
  const y = (body.y + body.h + 46) * k + view.y;
  p.line(body.x * k + view.x, y, (body.w + bow) * k + view.x, y, pen);
  for (let x = 0, i = 0; x <= body.w + bow; x += step, i++) {
    const sx = (body.x + x) * k + view.x;
    p.line(sx, y - 4, sx, y + 4, pen);
    if (step * k > 26 && i % 2 === 0) p.text(String(i * 2), sx, y + 15, 'body', 9, slate, 'center');
  }
}

/** The bow is 1 flat color with deck fittings drawn on it. */
function drawBow(p: Painter, layout: PlanLayout, view: View) {
  const { body, bow, tall } = layout;
  const f = floors[layout.bowFloor];
  const at = (a: number, b: number): Point =>
    tall
      ? [(body.x + body.w / 2 + b) * view.k + view.x, (body.y - a) * view.k + view.y]
      : [(body.x + body.w + a) * view.k + view.x, (body.y + body.h / 2 + b) * view.k + view.y];
  const half = (tall ? body.w : body.h) / 2;
  const s = 6;
  p.shape(
    [
      ['M', at(s, -half + s * 1.2)],
      ['C', at(bow * 0.47, -half + s * 1.6), at(bow * 0.86, -half * 0.4), at(bow - 22, 0)],
      ['C', at(bow * 0.86, half * 0.4), at(bow * 0.47, half - s * 1.6), at(s, half - s * 1.2)],
      ['Z']
    ],
    { fill: f.ground }
  );
  const pen = { stroke: f.ink, width: Math.max(0.6, 1.4 * view.k) };
  const ring = (a: number, b: number, r: number, fill?: string) => {
    const points = Array.from({ length: 28 }, (_, i) => {
      const t = (i / 28) * Math.PI * 2;
      return at(a + Math.cos(t) * r, b + Math.sin(t) * r);
    });
    p.shape([...points.map((point, i): Segment => [i ? 'L' : 'M', point]), ['Z']], fill ? { fill } : pen);
  };
  const line2 = (a1: number, b1: number, a2: number, b2: number) => {
    const [x1, y1] = at(a1, b1);
    const [x2, y2] = at(a2, b2);
    p.line(x1, y1, x2, y2, pen);
  };
  const u = Math.min(bow, half) / 100;
  // Windlass, 2 chains, hawse pipes, and bollards.
  ring(bow * 0.3, 0, 16 * u);
  ring(bow * 0.3, 0, 5 * u, f.ink);
  for (const side of [-1, 1]) {
    ring(bow * 0.62, side * half * 0.2, 5 * u);
    line2(bow * 0.3 + 14 * u, side * 7 * u, bow * 0.62 - 5 * u, side * half * 0.2);
    for (const d of [0, 11 * u]) ring(bow * 0.16 + d, side * half * 0.66, 3.4 * u, f.ink);
  }
  line2(bow * 0.06, -half * 0.42, bow * 0.06, half * 0.42);
}

function drawDoor(p: Painter, room: Room, box: Box, k: number, ground: string, ink: string, _tall: boolean) {
  const swing = doorBox(room, box, k);
  if (!swing) return;
  const size = swing.w;
  const wall = 11 * k;
  const pen = { stroke: ink, width: Math.max(0.6, 1.1 * k) };
  const arc = (cx: number, cy: number, from: number): Segment[] =>
    Array.from({ length: 9 }, (_, i): Segment => {
      const t = from + (i / 8) * (Math.PI / 2);
      return [i ? 'L' : 'M', [cx + Math.cos(t) * size, cy + Math.sin(t) * size]];
    });
  if (room.door === 'bottom' || room.door === 'top') {
    const { x } = swing;
    const y = room.door === 'bottom' ? box.y + box.h : box.y;
    p.rect(x, room.door === 'bottom' ? y - 1 : y - wall, size, wall + 1, { fill: ground });
    if (room.door === 'bottom') {
      p.line(x + size, y, x + size, y - size, pen);
      p.shape(arc(x + size, y, Math.PI), pen);
    } else {
      p.line(x + size, y, x + size, y + size, pen);
      p.shape(arc(x + size, y, Math.PI / 2), pen);
    }
  } else {
    const { y } = swing;
    const x = room.door === 'right' ? box.x + box.w : box.x;
    p.rect(room.door === 'right' ? x - 1 : x - wall, y, wall + 1, size, { fill: ground });
    if (room.door === 'right') {
      p.line(x, y + size, x - size, y + size, pen);
      p.shape(arc(x, y + size, Math.PI), pen);
    } else {
      p.line(x, y + size, x + size, y + size, pen);
      p.shape(arc(x, y + size, -Math.PI / 2), pen);
    }
  }
}

/** When rooms are too small for their names, their department speaks. */
function labelDepts(p: Painter, layout: PlanLayout, view: View, small: Room[]) {
  if (!small.length) return;
  for (const dept of layout.depts) {
    const rooms = layout.rooms.filter((room) => room.dept === dept.teamId);
    const without = rooms.filter((room) => small.includes(room)).length;
    if (without < rooms.length * 0.6) continue;
    const box = toScreen(dept, view);
    const label = fit(dept.name, 'display', [15, 13, 11, 10, 9], box.w - 16, 3);
    const broken = label.lines.some((text, i) => i < label.lines.length - 1 && text.endsWith('-') && !dept.name.includes(text));
    if (label.cut || broken || box.h < 30) continue;
    const h = label.lines.length * label.size * 1.15 + 10;
    const w = label.width + 14;
    // Over a room without a name, never over the name of another room.
    const named = layout.rooms.flatMap((room): Box[] => {
      const b = toScreen(room, view);
      const head = plate(room, b.w, b.h, view.k);
      return head.lines.length ? [{ x: b.x, y: b.y, w: 12 * view.k + Math.max(...head.lines.map((text) => measure(text, head.face, head.size))), h: 12 * view.k + head.h }] : [];
    });
    const spot = [box, ...rooms.filter((room) => small.includes(room)).map((room) => toScreen(room, view))]
      .map((b) => ({ x: Math.max(box.x + 4, Math.min(b.x + 4, box.x + box.w - w - 4)), y: Math.max(box.y + 4, Math.min(b.y + 4, box.y + box.h - h - 4)), w, h }))
      .find((b) => !named.some((other) => meets(b, other)));
    if (!spot) continue;
    p.rect(spot.x, spot.y, w, h, { fill: navy, stroke: white, width: 1 });
    label.lines.forEach((text, i) =>
      p.text(text, spot.x + 7, spot.y + 4 + label.size * (0.95 + i * 1.15), 'display', label.size, white)
    );
  }
}

/** What stands out about someone, in a few words. */
export function tagOf(chart: Chart, index: Index, spot: Spot): string {
  const person = chart.person[spot.id];
  if (spot.kind === 'left') return 'Was here';
  if (!person) return 'Open job';
  if (person.leave) return 'On leave';
  if (spot.kind === 'second') return 'Also here';
  if (person.kind === 'contractor') return 'Contractor';
  if ((index.seatsOf.get(person.id) ?? []).length > 1) return '2 roles';
  if ((index.dotted.get(person.id) ?? []).length) return '2 bosses';
  return '';
}

/** 1 person at the size there is: a face, a face and a first name, or a face
 * with name, job title, and what to know. */
export function drawSpot(p: Painter, chart: Chart, index: Index, place: Box & { spot: Spot; step?: number; under?: number }, floor: Floor, state: PlanState = {}) {
  const { spot, x, y, w, h } = place;
  const f = floors[floor];
  const person = chart.person[spot.id];
  const job = chart.job[spot.id];
  if (!person && !job) return;
  const name = person?.name ?? 'Open';
  const near = w >= 112;
  const named = !near && w >= 46;
  // Names stay clear of the next place in the row.
  const wide = nameSpace(place);
  const labels = !named ? null : person ? oneLine(firstName(name), wide) : jobLabel(job!.title, wide);
  const under = person ? 17 : (place.under ?? underJob(labels));
  const size = near ? Math.min(w * 0.5, h * 0.42) : named ? Math.min(w * 0.88, h - under) : Math.min(w * 0.88, h * 0.88);
  const px = near ? x + w * 0.03 : x + (w - size) / 2;
  const faint = spot.kind === 'left' || spot.kind === 'second' || Boolean(person?.leave);
  const thin = Math.max(0.6, Math.min(1.5, w / 60));

  const face = () => {
    if (!person) {
      p.rect(px + thin / 2, y + thin / 2, size - thin, size - thin, { stroke: f.ink, width: thin, dash: [Math.max(2, size / 12), Math.max(1.5, size / 16)] });
      if (size > 13) {
        const c = size * 0.16;
        p.line(px + size / 2 - c, y + size / 2, px + size / 2 + c, y + size / 2, { stroke: f.ink, width: thin * 1.4 });
        p.line(px + size / 2, y + size / 2 - c, px + size / 2, y + size / 2 + c, { stroke: f.ink, width: thin * 1.4 });
      }
      return;
    }
    const src = person.photo;
    if (!src || !p.photo(src, px, y, size)) p.flag(person.name, px, y, size);
    if (floor === 'white' || !person.photo)
      p.rect(px + 0.25, y + 0.25, size - 0.5, size - 0.5, { stroke: f.ink, width: 0.5 });
  };
  if (faint) {
    p.rect(px, y, size, size, { fill: f.ground });
    p.fade(spot.kind === 'left' ? 0.22 : 0.42, face);
    p.rect(px + thin / 2, y + thin / 2, size - thin, size - thin, { stroke: f.ink, width: thin, dash: [Math.max(2, size / 14), Math.max(1.5, size / 20)] });
  } else face();
  // Contractors wear a corner, like a visitor's badge.
  if (person?.kind === 'contractor' && size > 9) {
    const c = size * 0.26;
    p.shape([['M', [px + size - c, y]], ['L', [px + size, y]], ['L', [px + size, y + c]], ['Z']], { fill: floor === 'yellow' ? navy : yellow });
  }
  if (state.chosen === spot.id && spot.kind !== 'left') ringAt(p, px, y, size, floor);
  else if (state.hover === spot.id && spot.kind !== 'left')
    p.rect(px - 1.5, y - 1.5, size + 3, size + 3, { stroke: f.ink, width: 2 });

  if (named) {
    const shown = labels ?? initialsOf(name, wide);
    shown?.lines.forEach((text, i) => p.text(text, x + w / 2, y + size + 3 + shown.size * (1 + i * 1.15), shown.face, shown.size, f.ink, 'center'));
  }
  if (!near) return;
  const text = Math.max(10.5, Math.min(13.5, w / 13));
  const max = Math.min(w * 0.97, (place.step ?? w) - 12) - (px - x);
  let ty = y + size + text * 1.35;
  const small = Math.max(10, text * 0.88);
  // The last baseline, so that nothing hangs out of the place.
  const bottom = y + h - small * 0.25;
  // An open job goes by its title. “Open job” stands beside it once.
  const nameLines = fit(person ? name : job!.title, 'display', [text, text * 0.9, text * 0.8], max, person ? 2 : 4);
  for (const value of nameLines.lines) {
    p.text(value, px, ty, 'display', nameLines.size, f.ink);
    ty += nameLines.size * 1.16;
  }
  const tag = tagOf(chart, index, spot);
  const seat = spot.kind === 'second'
    ? (index.seatsOf.get(spot.id) ?? []).find((s) => !s.main)
    : undefined;
  const title = !person ? '' : seat ? (chart.role[seat.roleId]?.title ?? '') : index.titleOf(spot.id);
  const room = Math.max(1, Math.floor((bottom - ty) / (small * 1.18)) + 1);
  for (const value of wrap(title, 'body', small, max, Math.min(4, room)).lines) {
    p.text(value, px, ty, 'body', small, f.quiet);
    ty += small * 1.18;
  }
  // With room to spare, people speak for themselves.
  if (person?.job && w > 175 && spot.kind === 'person') {
    ty += small * 0.45;
    const lines = Math.floor((bottom - ty) / (small * 1.2)) + 1;
    if (lines > 1)
      for (const value of wrap(person.job, 'body', small * 0.95, max, Math.min(5, lines)).lines) {
        p.text(value, px, ty, 'body', small * 0.95, f.ink);
        ty += small * 1.18;
      }
  }
  // The space beside the face holds what is special about them.
  const side = px + size + 7;
  const sideW = x + w - side;
  if (sideW > 34) {
    let sy = y + small;
    if (tag) {
      for (const value of wrap(tag, 'strong', small, sideW, 2).lines) {
        p.text(value, side, sy, 'strong', small, f.ink);
        sy += small * 1.15;
      }
      const until = person?.leave?.until;
      if (until && w > 170) {
        for (const value of wrap(`Back ${sayDay(until)}`, 'body', small * 0.92, sideW, 3).lines) {
          p.text(value, side, sy, 'body', small * 0.92, f.quiet);
          sy += small * 1.1;
        }
      }
      sy += small * 0.4;
    }
    if (person && w > 190 && person.ask.length) {
      const lines = Math.max(0, Math.floor((y + size - sy) / (small * 1.1)));
      if (lines > 1) {
        p.text('Ask about', side, sy, 'strong', small * 0.92, f.ink);
        sy += small * 1.1;
        for (const value of wrap(person.ask.join(', '), 'body', small * 0.92, sideW, lines - 1).lines) {
          p.text(value, side, sy, 'body', small * 0.92, f.quiet);
          sy += small * 1.1;
        }
      }
    }
  }
}

function ringAt(p: Painter, x: number, y: number, size: number, floor: Floor) {
  const t = Math.max(2, Math.min(5, size * 0.07));
  p.rect(x - t * 0.5, y - t * 0.5, size + t, size + t, { stroke: floor === 'navy' ? navy : white, width: t });
  p.rect(x - t * 1.5, y - t * 1.5, size + t * 3, size + t * 3, { stroke: floor === 'red' || floor === 'navy' ? yellow : red, width: t });
}

type Label = { lines: string[]; face: 'display' | 'strong'; size: number };
const labelSizes = [['display', 11], ['display', 10], ['display', 9], ['strong', 10.5], ['strong', 9.5], ['strong', 8.5]] as const;

/** The largest way to write a name on 1 line without touching a neighbor. */
function oneLine(text: string, max: number): Label | null {
  for (const [face, size] of labelSizes) if (size <= max / 5 && measure(text, face, size) <= max) return { lines: [text], face, size };
  return null;
}
/** Initials are honest: the whole name is 1 zoom step or hover away. */
function initialsOf(name: string, max: number): Label | null {
  const letters = name.split(/\s+/).map((part) => Array.from(part)[0]).join('');
  return measure(letters, 'strong', 9) <= max ? { lines: [letters], face: 'strong', size: 9 } : null;
}
/** The width a name may take under a face, clear of the names next to it. */
const nameSpace = (place: { w: number; step?: number }) => Math.min(place.w, (place.step ?? place.w) - Math.max(6, place.w * 0.1));
/** The height a job's title takes under its empty place. */
const underJob = (label: Label | null) => (label && label.lines.length > 1 ? label.lines.length * label.size * 1.15 + 5 : 17);
/** An open job says which job it is, on up to 3 lines if it must. */
function jobLabel(title: string, max: number): Label | null {
  const line = oneLine(title, max);
  if (line) return line;
  for (const [size, lines] of [[10, 2], [9, 2], [8.5, 2], [9, 3], [8.5, 3], [7.5, 1], [7.5, 2]] as const) {
    const made = wrap(title, 'strong', size, max, lines);
    const broken = made.lines.some((text, i) => i < made.lines.length - 1 && text.endsWith('-') && !title.includes(text));
    if (!made.cut && !broken) return { lines: made.lines, face: 'strong', size };
  }
  return oneLine('Open', max);
}

export const faceOf = (place: Box) => {
  const near = place.w >= 112;
  const size = near ? Math.min(place.w * 0.5, place.h * 0.42) : place.w >= 46 ? Math.min(place.w * 0.88, place.h - 17) : Math.min(place.w, place.h) * 0.88;
  return { x: near ? place.x + place.w * 0.03 : place.x + (place.w - size) / 2, y: place.y, size };
};
export const faceCenter = (place: Box): Point => {
  const face = faceOf(place);
  return [face.x + face.size / 2, face.y + face.size / 2];
};

/** Lights out: the plan goes navy, and the people who matter stay lit. */
function drawDark(p: Painter, chart: Chart, index: Index, layout: PlanLayout, view: View, state: PlanState, placed: Map<string, Placed>) {
  const dark = state.dark!;
  const all = state.screen ?? { w: 1e5, h: 1e5 };
  p.fade(0.93 * dark, () => p.rect(0, 0, all.w, all.h, { fill: navy }));
  p.fade(dark, () => {
    const pen = { stroke: '#5a6d8f', width: 0.9 };
    p.shape(hullPath(layout, view), pen);
    const titles: Box[] = [];
    for (const room of layout.rooms) {
      const box = toScreen(room, view);
      p.rect(box.x, box.y, box.w, box.h, pen);
      const lit = (state.lit ?? state.way ?? []).some((id) => room.spots.some((spot) => spot.id === id && spot.kind !== 'second'));
      const head = plate(room, box.w, box.h, view.k);
      if (lit && head.lines.length) titles.push({ x: box.x + 12 * view.k, y: box.y + 12 * view.k, w: Math.max(...head.lines.map((text) => measure(text, head.face, head.size))), h: head.lines.length * head.size * 1.1 });
      head.lines.forEach((text, i) =>
        p.text(text, box.x + 12 * view.k, box.y + 12 * view.k + head.size * (0.86 + i * 1.1), head.face, head.size, lit ? white : '#8495b3')
      );
    }
    const way = (state.way ?? []).map((id) => placed.get(id)).filter((place): place is Placed => Boolean(place));
    if (way.length > 1) drawWay(p, way.map(faceCenter), state.drawn ?? 1);
    const ids = state.way ?? state.lit ?? [];
    for (const light of lights(ids, placed, all, index.nameOf, Boolean(state.way), state.avoid, titles)) {
      const { x, y, w: size } = light.face;
      const t = Math.max(2, size * 0.06);
      p.rect(x - t, y - t, size + t * 2, size + t * 2, { fill: yellow });
      const person = chart.person[light.id];
      if (person) {
        if (!person.photo || !p.photo(person.photo, x, y, size)) p.flag(person.name, x, y, size);
      } else p.rect(x, y, size, size, { fill: navy });
      if (light.label) {
        const { box, text } = light.label;
        p.rect(box.x, box.y, box.w, box.h, { fill: yellow });
        p.text(text, box.x + 5, box.y + 12.5, 'display', 11, navy);
      }
    }
  });
}

export type Light = { id: string; face: Box; label: { text: string; box: Box } | null };

/** Lit people, and their names where there is space. No name covers a face or
 * another name; whoever stays without 1 is named in the panel. */
export function lights(ids: string[], placed: Map<string, Box>, screen: { w: number; h: number }, nameOf: (id: string) => string, way: boolean, avoid?: Box, titles: Box[] = []): Light[] {
  const spots = ids.flatMap((id) => {
    const place = placed.get(id);
    return place ? [{ id, own: faceOf(place).size, at: faceCenter(place) }] : [];
  });
  const out = spots.map(({ id, own, at: [cx, cy] }): Light => {
    // Lit people grow a little, so they can be read even from far away, but
    // not into each other.
    const near = Math.min(...spots.filter((other) => other.id !== id).map((other) => Math.max(Math.abs(other.at[0] - cx), Math.abs(other.at[1] - cy))));
    const size = Math.max(own, Math.min(way ? 26 : 30, near - 6));
    return { id, face: { x: cx - size / 2, y: cy - size / 2, w: size, h: size }, label: null };
  });
  const taken = [...out.map(({ face }) => ({ x: face.x - 3, y: face.y - 3, w: face.w + 6, h: face.h + 6 })), ...(avoid ? [avoid] : [])];
  // On a way, the 2 ends matter most. In an answer, the best match does.
  const order = way && out.length > 2 ? [out[0]!, out[out.length - 1]!, ...out.slice(1, -1)] : out;
  for (const light of order) {
    const { x, y, w: size } = light.face;
    const gap = Math.max(2, size * 0.06) + 1.5;
    const name = nameOf(light.id);
    // The names of their rooms stay readable too, if there is another place.
    search: for (const [text, spare] of [[name, titles], [firstName(name), titles], [name, []], [firstName(name), []]] as [string, Box[]][]) {
      const w = measure(text, 'display', 11) + 10;
      const inside = (left: number) => Math.max(2, Math.min(screen.w - w - 2, left));
      const middle = inside(x + size / 2 - w / 2);
      const tries: Point[] = [];
      for (const top of [y + size + gap, y - gap - 17]) for (const left of [middle, inside(x - gap), inside(x + size + gap - w)]) tries.push([left, top]);
      tries.push([x + size + gap, y + size / 2 - 8.5], [x - gap - w, y + size / 2 - 8.5]);
      for (const [left, top] of tries) {
        const box = { x: left, y: top, w, h: 17 };
        if (left < 2 || left + w > screen.w - 2 || top < 2 || top + 17 > screen.h - 2) continue;
        if (taken.some((other) => meets(box, other)) || spare.some((other) => meets(box, other))) continue;
        light.label = { text, box };
        taken.push({ x: left - 2, y: top - 2, w: w + 4, h: 21 });
        break search;
      }
    }
  }
  return out;
}

function drawWay(p: Painter, points: Point[], drawn: number) {
  const lengths = points.slice(1).map((point, i) => Math.hypot(point[0] - points[i]![0], point[1] - points[i]![1]));
  let left = lengths.reduce((a, b) => a + b, 0) * drawn;
  lengths.forEach((length, i) => {
    if (left <= 0) return;
    const [x1, y1] = points[i]!;
    const [x2, y2] = points[i + 1]!;
    const t = Math.min(1, left / (length || 1));
    p.line(x1, y1, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, { stroke: yellow, width: 5 });
    left -= length;
  });
}

/** Tracing paper over the plan, with the moves drawn on it in red. */
function drawSheet(p: Painter, chart: Chart, index: Index, layout: PlanLayout, view: View, state: PlanState, placed: Map<string, Placed>) {
  const m = 34;
  const box = toScreen({ x: -m, y: -m, w: layout.w + m * 2, h: layout.h + m * 2 }, view);
  p.fade(0.62 * state.sheet!, () => p.rect(box.x, box.y, box.w, box.h, { fill: white }));
  p.fade(state.sheet!, () => {
    p.rect(box.x, box.y, box.w, box.h, { stroke: red, width: 1.5 });
    const c = 14;
    for (const [cx, cy] of [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]] as const) {
      p.line(cx - c, cy, cx + c, cy, { stroke: red, width: 1.5 });
      p.line(cx, cy - c, cx, cy + c, { stroke: red, width: 1.5 });
    }
    const from = new Map<string, Placed>();
    for (const room of layout.rooms)
      for (const place of seats(room, view)) if (place.spot.kind === 'left') from.set(place.spot.id, place);
    for (const id of state.moved ?? []) {
      const to = placed.get(id);
      if (!to || to.spot.kind === 'left') continue;
      const old = from.get(id);
      if (!old) continue;
      const [x1, y1] = faceCenter(old);
      const [x2, y2] = faceCenter(to);
      p.line(x1, y1, x2, y2, { stroke: red, width: 1.75, dash: [6, 4] });
      const s = faceOf(old);
      p.rect(s.x, s.y, s.size, s.size, { stroke: red, width: 1.5, dash: [4, 3] });
    }
    for (const id of state.moved ?? []) {
      const to = placed.get(id);
      if (!to || to.spot.kind === 'left' || state.lifted === id) continue;
      const s = faceOf(to);
      p.rect(to.x - 2, to.y - 2, to.w + 2, to.h * (to.w >= 112 ? 1 : 0.98), { fill: white });
      drawSpot(p, chart, index, to, 'white', { ...state, chosen: state.chosen, hover: state.hover });
      p.rect(s.x - 2, s.y - 2, s.size + 4, s.size + 4, { stroke: red, width: 3 });
    }
  });
}

export function roomCount(room: Room): string {
  const people = room.spots.filter((spot) => spot.kind === 'person').length;
  return plural(people, 'person', 'people');
}

/** Draws a flag for painters that have no ready-made copies. */
export const paintFlag = (p: Painter, name: string, x: number, y: number, size: number) => drawFlag(p, name, x, y, size);
