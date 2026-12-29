import { indexOf } from '~/org/query';
import type { Chart, Floor } from '~/org/types';

export const nodeW = 208;
export const nodeH = 66;
const gapX = 18;
const gapY = 8;
const drop = 14;

export type TreeNode = { id: string; x: number; y: number; reports: number; floor: Floor; depth: number; more: number };
/** A spar carries the people who report to the person standing on it. */
export type Spar = { from: string; x: number; y: number; w: number; h: number };
export type TreeLayout = { w: number; h: number; nodes: TreeNode[]; spars: Spar[] };

type Block = { w: number; h: number; put: (x: number, y: number) => void };

export type TreeOptions = {
  /** Show only this person and everyone below. */
  root?: string;
  /** Stop after this many levels and say how many people are below. */
  levels?: number;
  /** Width over height to aim for. */
  ratio?: number;
};

/** The classic tree from main reporting lines. Upper levels spread out in
 * rows; lower levels hang in columns, so it stays close to a slide's shape. */
export function layoutTree(chart: Chart, options: TreeOptions = {}): TreeLayout {
  const index = indexOf(chart);
  const target = options.ratio ?? 16 / 9;
  const roots = options.root
    ? [options.root]
    : [...index.roots].sort((a, b) => index.below(b).size - index.below(a).size);
  const floors = new Map<string, Floor>();
  const floorOf = (id: string): Floor => {
    const team = index.teamOf(id);
    if (!team) return 'white';
    let floor = floors.get(team.id);
    if (!floor) {
      floor = [...index.teamPath(team.id)].reverse().find((t) => t.floor)?.floor || 'white';
      floors.set(team.id, floor);
    }
    return floor;
  };
  let deepest = 1;
  const depthOf = (id: string, depth: number) => {
    deepest = Math.max(deepest, depth);
    if (depth < 60) for (const report of index.reportsOf(id)) depthOf(report, depth + 1);
  };
  for (const root of roots) depthOf(root, 1);

  const order = (ids: string[]) =>
    [...ids].sort((a, b) => {
      const place = (id: string) => index.mainSeat(id)?.order ?? 1e6 + (chart.job[id]?.order ?? 0);
      return Number(index.reportsOf(b).length > 0) - Number(index.reportsOf(a).length > 0) || place(a) - place(b);
    });

  /** `rows` upper levels always spread out. Below them a team hangs in 1
   * column, or in several when 1 would be taller than `tallest`. `pack`
   * puts people of an upper level on top of each other too. */
  const make = (rows: number, tallest: number, pack: boolean): TreeLayout => {
    const nodes: TreeNode[] = [];
    const spars: Spar[] = [];
    const height = (blocks: Block[]) => blocks.reduce((sum, b) => sum + b.h + gapY, -gapY);
    const columns = (blocks: Block[], room: number): Block => {
      const cols: Block[][] = [[]];
      for (const b of blocks) {
        const last = cols[cols.length - 1]!;
        if (last.length && height([...last, b]) > room) cols.push([b]);
        else last.push(b);
      }
      const widths = cols.map((col) => Math.max(...col.map((b) => b.w)));
      return {
        w: widths.reduce((sum, w) => sum + w + gapX, -gapX),
        h: Math.max(...cols.map(height)),
        put: (x, y) => {
          let cx = x;
          cols.forEach((col, i) => {
            let cy = y;
            for (const b of col) {
              b.put(cx, cy);
              cy += b.h + gapY;
            }
            cx += widths[i]! + gapX;
          });
        }
      };
    };
    const block = (id: string, depth: number, room: number): Block => {
      const reports = order(index.reportsOf(id));
      const stop = options.levels !== undefined && depth >= options.levels;
      const more = stop && reports.length ? index.below(id).size : 0;
      const self = (x: number, y: number) =>
        nodes.push({ id, x, y, reports: reports.length, floor: floorOf(id), depth, more });
      if (!reports.length || stop) return { w: nodeW, h: nodeH, put: self };
      const inner = Math.max(nodeH, room - nodeH - drop);
      const kids = reports.map((report) => block(report, depth + 1, inner));
      const single = height(kids);
      if (depth > rows && nodeH + gapY + single <= Math.max(room, nodeH * 2 + gapY)) {
        const w = Math.max(...kids.map((b) => b.w));
        return {
          w: w + 14,
          h: nodeH + gapY + single,
          put: (x, y) => {
            self(x, y);
            spars.push({ from: id, x, y: y + nodeH, w: 5, h: gapY + single });
            let cy = y + nodeH + gapY;
            for (const b of kids) {
              b.put(x + 14, cy);
              cy += b.h + gapY;
            }
          }
        };
      }
      const heads = kids.filter((_, i) => index.reportsOf(reports[i]!).length > 0);
      const leaves = kids.filter((_, i) => index.reportsOf(reports[i]!).length === 0);
      // Only bare boxes may stack: a team under another would look like part of it.
      const pile = pack && heads.every((b) => b.h === nodeH);
      const parts = depth <= rows && !pile ? [...heads] : heads.length ? [columns(heads, inner)] : [];
      // Few enough people stand side by side, as on a slide.
      if (depth <= rows && !pile && !heads.length && leaves.length < 7) parts.push(...leaves);
      else if (leaves.length) parts.unshift(columns(leaves, depth <= rows && !pile && heads.length ? Math.max(...heads.map((b) => b.h)) : inner));
      const w = parts.reduce((sum, b) => sum + b.w + gapX, -gapX);
      const width = Math.max(w, nodeW);
      const x0 = (width - w) / 2;
      return {
        w: width,
        h: nodeH + drop + Math.max(...parts.map((b) => b.h)),
        put: (x, y) => {
          self(x + (depth <= rows ? width / 2 - nodeW / 2 : 0), y);
          spars.push({ from: id, x: x + x0, y: y + nodeH, w, h: 5 });
          let cx = x + x0;
          for (const b of parts) {
            b.put(cx, y + nodeH + drop);
            cx += b.w + gapX;
          }
        }
      };
    };
    const tops = roots.map((root) => block(root, 1, tallest));
    const heads = tops.filter((_, i) => index.reportsOf(roots[i]!).length > 0);
    const alone = tops.filter((_, i) => index.reportsOf(roots[i]!).length === 0);
    const all = [...heads];
    if (alone.length) all.push(columns(alone, tallest));
    let x = 0;
    let h = 0;
    for (const b of all) {
      b.put(x, 0);
      x += b.w + gapX * 2;
      h = Math.max(h, b.h);
    }
    return { w: Math.max(nodeW, x - gapX * 2), h: Math.max(nodeH, h), nodes, spars };
  };

  let best: TreeLayout | null = null;
  let score = 0;
  const total = roots.reduce((sum, root) => sum + index.below(root).size + 1, 0);
  const ideal = Math.sqrt((total * (nodeW + gapX) * (nodeH + gapY)) / target);
  for (let rows = Math.min(1, deepest - 1); rows <= Math.min(3, deepest); rows++)
    for (const stretch of [0.55, 0.8, 1, 1.2, 1.45, 1.75, 2.1, 2.6])
      for (const pack of [false, true]) {
      const layout = make(rows, Math.max(ideal * stretch, 3 * nodeH), pack);
      const scale = Math.min((target * 900) / layout.w, 900 / layout.h, 1.6);
      const value = scale * (1 + 0.06 * rows) * (pack ? 0.88 : 1);
      if (value > score * 1.001) {
        score = value;
        best = layout;
      }
    }
  return best ?? { w: nodeW, h: nodeH, nodes: [], spars: [] };
}
