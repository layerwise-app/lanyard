import { indexOf } from '~/org/query';
import type { Chart, Floor } from '~/org/types';
import { plate } from './plate';
import { fit } from './text';

/** Lays teams out as rooms on a deck. World units: 1 place is 100 x 122. */
export const cellW = 100;
export const cellH = 122;
const pad = 12;

export type Box = { x: number; y: number; w: number; h: number };

export type Spot = {
  id: string;
  /** `second`: also works here. `left`: was here before a what-if move. */
  kind: 'person' | 'job' | 'second' | 'left';
};

export type Room = Box & {
  teamId: string;
  name: string;
  floor: Floor;
  /** Top-level team this room belongs to. */
  dept: string;
  spots: Spot[];
  cols: number;
  rows: number;
  /** Which wall the door is in. */
  door: 'top' | 'bottom' | 'left' | 'right';
};

export type PlanLayout = {
  w: number;
  h: number;
  tall: boolean;
  body: Box;
  passage: Box | null;
  bow: number;
  bowFloor: Floor;
  rooms: Room[];
  depts: (Box & { teamId: string; name: string; floor: Floor })[];
  people: number;
};

type Node = { id: string; own: boolean; kids: Node[]; weight: number };

const labelSize = 25;
/** Phones show the whole ship small, so names need more of the room. */
const phoneLabel = 41;
/** A door in the top wall swings into the corner where a name could reach. */
const doorSpace = 40;

/** Room for a name plate and `n` people? Returns the grid, or null. */
function grid(box: Box, n: number, name: string, door: Room['door'], size: number) {
  const w = box.w - pad * 2;
  const label = fit(name, 'display', [size, size * 0.85], w - (door === 'top' ? doorSpace : 0), 3);
  const broken = label.cut || label.lines.some((line, i) => i < label.lines.length - 1 && line.endsWith('-') && !name.includes(line));
  if (w < cellW || broken) return null;
  const h = box.h - pad * 2 - label.lines.length * label.size * 1.1 - 10;
  const cols = Math.floor(w / cellW);
  const rows = Math.floor(h / cellH);
  if (cols * rows < Math.max(1, n)) return null;
  // Fewest rows that hold everyone, so people sit in full lines.
  let best = { cols, rows: Math.max(1, Math.ceil(n / cols)), size: 0 };
  for (let c = 1; c <= Math.max(1, n); c++) {
    const r = Math.ceil(Math.max(1, n) / c);
    const size = Math.min(w / (c * cellW), h / (r * cellH));
    if (size > best.size) best = { cols: c, rows: r, size };
  }
  return best;
}

/** Room for the measures drawn around a ship. */
export const around = (tall: boolean) => (tall ? { l: 20, r: 74, t: 16, b: 26 } : { l: 24, r: 24, t: 24, b: 78 });

/** Fits a drawing into a space, with room for the lines around the ship. */
export function fitPlan(layout: Pick<PlanLayout, 'w' | 'h' | 'tall'>, w: number, h: number, margin = 14): { k: number; x: number; y: number } {
  const extra = around(layout.tall);
  const worldW = layout.w + extra.l + extra.r;
  const worldH = layout.h + extra.t + extra.b;
  const k = Math.min((w - margin * 2) / worldW, (h - margin * 2) / worldH);
  return {
    k,
    x: (w - worldW * k) / 2 + extra.l * k,
    y: (h - worldH * k) / 2 + extra.t * k
  };
}

/** A space on a screen or a page that the plan will be fitted into. */
export type Space = { w: number; h: number; margin?: number };

/** Whether every room shows its name at this zoom. */
export const allNamed = (layout: Pick<PlanLayout, 'rooms'>, k: number): boolean =>
  layout.rooms.every((room) => plate(room, room.w * k, room.h * k, k).size > 0);

/** How the search for room names goes: letters of at least this size first,
 * then smaller ones. */
const nameSizes = [9, 8, 7];
const nameRounds = 40;
/** Past this, the people would be too small to see. */
const mostGrown = 2;
/** A name that is only missing beside an open panel is worth less. */
const someGrown = 1.35;

/** `spaces` are where the whole plan will be seen, the most important first.
 * Rooms grow until every name can be read in all of them.
 * `left` holds people who are drawn where they used to be, by team. */
export function layoutPlan(chart: Chart, ratio: number, left?: Map<string, string[]>, spaces: Space[] = []): PlanLayout {
  const index = indexOf(chart);
  const tall = ratio < 1;
  const label = tall && Object.keys(chart.team).length < 45 ? phoneLabel : labelSize;
  const spots = new Map<string, Spot[]>();
  for (const team of Object.values(chart.team)) {
    const list: Spot[] = (index.teamSeats.get(team.id) ?? []).map((seat) => ({
      id: seat.personId,
      kind: seat.main ? 'person' : 'second'
    }));
    const jobs: Spot[] = (index.teamJobs.get(team.id) ?? []).map((job) => ({ id: job.id, kind: 'job' }));
    // An open job that leads the team comes first, like a lead would.
    const lead = jobs.findIndex((job) => job.id === team.leadId);
    if (lead > -1) list.unshift(...jobs.splice(lead, 1));
    list.push(...jobs);
    for (const id of left?.get(team.id) ?? []) list.push({ id, kind: 'left' });
    spots.set(team.id, list);
  }

  const tops = index.children.get('') ?? [];
  const single = tops.length === 1 && (index.children.get(tops[0]!.id) ?? []).length > 0;
  const bridge = single && spots.get(tops[0]!.id)!.length ? tops[0]! : null;
  const deptTeams = single ? (index.children.get(tops[0]!.id) ?? []) : tops;
  const extra = new Map<string, number>();
  const count = (id: string) => spots.get(id)!.length;
  const need = (id: string) =>
    (Math.max(count(id), 1) * cellW * cellH * 1.06 + 9000) * (extra.get(id) ?? 1);
  const nodeFor = (id: string): Node => {
    const kids = (index.children.get(id) ?? []).map((team) => nodeFor(team.id));
    // A team that only holds other teams needs no room of its own.
    const own = count(id) > 0 || !kids.length;
    return { id, own, kids, weight: (own ? need(id) : 0) + kids.reduce((sum, kid) => sum + kid.weight, 0) };
  };

  const floorOf = new Map<string, Floor>();
  const cycle: Floor[] = ['yellow', 'white', 'navy', 'white'];
  deptTeams.forEach((team, i) => floorOf.set(team.id, team.floor || cycle[i % cycle.length]!));

  const shape = tall ? Math.max(0.42, Math.min(ratio, 0.95)) : Math.min(Math.max(ratio, 1), 3);
  let first: PlanLayout | null = null;
  let best: { layout: PlanLayout; missing: number; grown: number } | null = null;
  let before = new Map<string, number>();
  let named = 0;
  for (let round = 0; ; round++) {
    const depts = deptTeams.map((team) => nodeFor(team.id));
    // With 1 department, its teams tell the floors apart instead.
    const lone = depts.length === 1;
    const total = depts.reduce((sum, node) => sum + node.weight, 0);
    const bridgeArea = bridge ? need(bridge.id) : 0;
    const lane = depts.length > 1 ? 44 : 0;
    // The bow takes a share of the length, so the body is a little shorter.
    const area = (total + bridgeArea) * 1.03;
    const long = tall ? Math.sqrt(area / shape) * 0.95 : Math.sqrt(area * shape) * 0.95;
    const beam = area / long + lane;
    const bow = beam * (tall ? 0.28 : 0.27);
    const rooms: Room[] = [];
    const deptBoxes: PlanLayout['depts'] = [];
    let fits = true;

    const place = (node: { id: string }, box: Box, dept: string, floor: Floor, door: Room['door']) => {
      const team = chart.team[node.id]!;
      const inner = { x: box.x + 4, y: box.y + 4, w: box.w - 8, h: box.h - 8 };
      const g = grid(inner, count(node.id), team.name, door, label);
      if (!g) {
        fits = false;
        extra.set(node.id, (extra.get(node.id) ?? 1) * 1.07);
      }
      rooms.push({
        ...inner,
        teamId: node.id,
        name: team.name,
        floor,
        dept,
        spots: spots.get(node.id)!,
        cols: g?.cols ?? 1,
        rows: g?.rows ?? 1,
        door
      });
    };
    type Piece = { weight: number; draw: (box: Box) => void };
    // Splits a list in 2 halves again and again. Keeps the order, so a small
    // change to a team doesn't shuffle the whole ship.
    const split = (pieces: Piece[], box: Box) => {
      if (!pieces.length) return;
      if (pieces.length === 1) return pieces[0]!.draw(box);
      const sum = pieces.reduce((s, piece) => s + piece.weight, 0);
      let at = 1;
      let best = Infinity;
      let run = 0;
      for (let i = 1; i < pieces.length; i++) {
        run += pieces[i - 1]!.weight;
        if (Math.abs(sum / 2 - run) < best) {
          best = Math.abs(sum / 2 - run);
          at = i;
        }
      }
      const a = pieces.slice(0, at);
      const share = a.reduce((s, piece) => s + piece.weight, 0) / sum;
      if (box.w > box.h * 1.05) {
        split(a, { ...box, w: box.w * share });
        split(pieces.slice(at), { ...box, x: box.x + box.w * share, w: box.w * (1 - share) });
      } else {
        split(a, { ...box, h: box.h * share });
        split(pieces.slice(at), { ...box, y: box.y + box.h * share, h: box.h * (1 - share) });
      }
    };
    const block = (node: Node, dept: string, floor: Floor, door: Room['door'], top = false): Piece => ({
      weight: node.weight,
      draw: (box) => {
        if (top) deptBoxes.push({ ...box, teamId: node.id, name: chart.team[node.id]!.name, floor });
        const inner = top ? { x: box.x + 5, y: box.y + 5, w: box.w - 10, h: box.h - 10 } : box;
        const own: Piece[] = node.own
          ? [{ weight: need(node.id), draw: (b) => place(node, b, dept, chart.team[node.id]!.floor || floor, door) }]
          : [];
        split([...own, ...node.kids.map((kid, i) => block(kid, dept, lone && top ? chart.team[kid.id]!.floor || cycle[(i + 1) % cycle.length]! : floor, door))], inner);
      }
    });

    // Departments go to port or starboard, whichever side is lighter.
    const sides: [Node[], Node[]] = [[], []];
    const load: [number, number] = [0, 0];
    for (const node of [...depts].sort((a, b) => b.weight - a.weight)) {
      const side = load[0] <= load[1] ? 0 : 1;
      sides[side].push(node);
      load[side] += node.weight;
    }
    const inOrder = (a: Node, b: Node) => depts.indexOf(a) - depts.indexOf(b);
    sides[0].sort(inOrder);
    sides[1].sort(inOrder);
    const one = !sides[1].length;

    const body: Box = tall ? { x: 0, y: bow, w: beam, h: long } : { x: 0, y: 0, w: long, h: beam };
    const bridgeLong = bridge ? Math.max((tall ? 1.4 * cellH : cellW) + pad * 3 + (tall ? 20 : 0), (bridgeArea / area) * long) : 0;
    const hold: Box = tall
      ? { x: 0, y: bow + bridgeLong, w: beam, h: long - bridgeLong }
      : { x: 0, y: 0, w: long - bridgeLong, h: beam };
    let passage: Box | null = null;
    const draw = (nodes: Node[], box: Box, door: Room['door']) =>
      split(nodes.map((node) => block(node, node.id, floorOf.get(node.id)!, door, true)), box);
    if (one) draw(sides[0], hold, tall ? 'top' : 'right');
    else {
      const share = load[0] / (load[0] + load[1]);
      const free = beam - lane;
      if (tall) {
        passage = { x: free * share, y: hold.y, w: lane, h: hold.h };
        draw(sides[0], { ...hold, w: free * share }, 'right');
        draw(sides[1], { ...hold, x: free * share + lane, w: free * (1 - share) }, 'left');
      } else {
        passage = { x: 0, y: free * share, w: hold.w, h: lane };
        draw(sides[0], { ...hold, h: free * share }, 'bottom');
        draw(sides[1], { ...hold, y: free * share + lane, h: free * (1 - share) }, 'top');
      }
    }
    const bowFloor: Floor = bridge ? bridge.floor || 'red' : 'red';
    if (bridge) {
      const box = tall ? { x: 0, y: bow, w: beam, h: bridgeLong } : { x: hold.w, y: 0, w: bridgeLong, h: beam };
      place(bridge, box, bridge.id, bowFloor, tall ? 'bottom' : 'left');
    }
    const layout: PlanLayout = {
      w: tall ? beam : long + bow,
      h: tall ? long + bow : beam,
      tall,
      body,
      passage,
      bow,
      bowFloor,
      rooms,
      depts: deptBoxes,
      people: Object.keys(chart.person).length
    };
    if (!first && !fits && round <= 160) continue;
    if (!first) {
      first = layout;
      before = new Map(extra);
    }
    const least = nameSizes[Math.floor(named / nameRounds)]!;
    const small = new Set<string>();
    let missing = 0;
    spaces.forEach((space, i) => {
      const { k } = fitPlan(layout, space.w, space.h, space.margin);
      for (const room of rooms) {
        const { size } = plate(room, room.w * k, room.h * k, k);
        if (size < least) small.add(room.teamId);
        if (!size) missing += i ? 1 : 1000;
      }
    });
    // Bigger rooms make everyone smaller, so a name may cost only so much.
    const grown = (layout.w * layout.h) / (first.w * first.h);
    if (fits && !small.size && grown < 1.3) return layout;
    const most = best && best.missing < 1000 ? someGrown : mostGrown;
    if (!best || (fits && grown < most && (missing < best.missing || (missing === best.missing && grown < best.grown)))) best = { layout, missing, grown };
    named++;
    // Most rooms are too small: go for the smallest letters at once.
    if (named === 1 && small.size > rooms.length / 2) named = (nameSizes.length - 1) * nameRounds + 1;
    const done = fits && !small.size;
    if (named >= nameSizes.length * nameRounds) return best.layout;
    const over = done || grown >= most;
    if (over && least === nameSizes.at(-1)) return best.layout;
    if (over || named % nameRounds === 0) {
      if (over) named = (Math.floor(named / nameRounds) + 1) * nameRounds;
      extra.clear();
      for (const [id, by] of before) extra.set(id, by);
    } else for (const id of small) extra.set(id, (extra.get(id) ?? 1) * 1.07);
  }
}
