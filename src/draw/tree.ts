import { config } from '~/lanyard.config';
import { indexOf } from '~/org/query';
import type { Chart } from '~/org/types';
import type { Box, Spot } from './plan-layout';
import type { Painter } from './painter';
import { type PlanState, type View, floors, tagOf } from './plan';
import { type TreeLayout, type TreeNode, nodeH, nodeW } from './tree-layout';
import { fit, wrap } from './text';

const { navy, white, yellow, red, slate, line } = config.colors;

export const nodeBox = (node: TreeNode, view: View): Box => ({
  x: node.x * view.k + view.x,
  y: node.y * view.k + view.y,
  w: nodeW * view.k,
  h: nodeH * view.k
});

export function drawTree(p: Painter, chart: Chart, tree: TreeLayout, view: View, state: PlanState = {}) {
  const index = indexOf(chart);
  const { k } = view;
  const lit = state.dark ? new Set(state.way ?? state.lit ?? []) : null;
  const seen = (b: Box) => !state.screen || (b.x < state.screen.w && b.y < state.screen.h && b.x + b.w > 0 && b.y + b.h > 0);
  if (state.dark && state.screen)
    p.fade(state.dark, () => p.rect(0, 0, state.screen!.w, state.screen!.h, { fill: navy }));
  const dark = (state.dark ?? 0) > 0.5;
  for (const spar of tree.spars) {
    const b = { x: spar.x * k + view.x, y: spar.y * k + view.y, w: spar.w * k, h: spar.h * k };
    if (seen(b)) p.rect(b.x, b.y, Math.max(1, b.w), Math.max(1, b.h), { fill: dark ? '#5a6d8f' : navy });
  }
  const at = new Map(tree.nodes.map((node) => [node.id, node]));
  // Dotted lines show for the chosen person, so the tree stays clear.
  if (state.chosen)
    for (const from of [state.chosen])
      for (const dotted of index.dotted.get(from) ?? []) {
        const a = at.get(from);
        const b = at.get(dotted.to);
        if (!a || !b) continue;
        const ab = nodeBox(a, view);
        const bb = nodeBox(b, view);
        p.line(ab.x + ab.w / 2, ab.y + ab.h / 2, bb.x + bb.w / 2, bb.y + bb.h / 2, { stroke: red, width: 2, dash: [2, 5] });
      }
  for (const node of tree.nodes) {
    const b = nodeBox(node, view);
    if (!seen(b)) continue;
    const off = lit ? !lit.has(node.id) : false;
    const paint = () => drawNode(p, chart, node, b, state, dark);
    if (off) p.fade(1 - 0.82 * (state.dark ?? 0), paint);
    else paint();
  }
}

function drawNode(p: Painter, chart: Chart, node: TreeNode, b: Box, state: PlanState, dark: boolean) {
  const index = indexOf(chart);
  const person = chart.person[node.id];
  const boss = node.reports > 0;
  const floor = boss ? (node.floor === 'white' ? 'navy' : node.floor) : 'white';
  const f = floors[floor];
  const s = b.w / nodeW;
  p.rect(b.x, b.y, b.w, b.h, boss ? { fill: f.ground } : { fill: white });
  if (!boss && !dark) p.line(b.x, b.y + b.h, b.x + b.w, b.y + b.h, { stroke: line, width: Math.max(0.4, s) });
  if (floor === 'navy' && dark) p.rect(b.x, b.y, b.w, b.h, { stroke: white, width: 1 });
  const pad = 7 * s;
  const size = b.h - pad * 2;
  if (person) {
    if (!person.photo || !p.photo(person.photo, b.x + pad, b.y + pad, size)) p.flag(person.name, b.x + pad, b.y + pad, size);
  } else p.rect(b.x + pad, b.y + pad, size, size, { stroke: f.ink, width: Math.max(0.5, 1.2 * s), dash: [4 * s, 3 * s] });
  if (state.chosen === node.id) p.rect(b.x - 2, b.y - 2, b.w + 4, b.h + 4, { stroke: floor === 'red' ? yellow : red, width: 4 });
  else if (state.hover === node.id) p.rect(b.x - 1, b.y - 1, b.w + 2, b.h + 2, { stroke: navy, width: 2 });
  if (s < 0.3) return;
  const x = b.x + pad * 2 + size;
  const max = (b.x + b.w - pad - x) / s;
  const spot: Spot = { id: node.id, kind: person ? 'person' : 'job' };
  const tag = tagOf(chart, index, spot);
  const lines = nodeText(person?.name ?? 'Open job', index.titleOf(node.id), max, node.more ? `${node.more} more below` : tag && person ? tag : '');
  let y = b.y + (b.h - lines.reduce((sum, item) => sum + item.size * 1.16 * s, 0)) / 2;
  for (const item of lines) {
    y += item.size * 1.16 * s;
    p.text(item.text, x, y - item.size * 0.28 * s, item.face, item.size * s, item.face === 'body' ? (floor === 'white' ? slate : f.quiet) : f.ink);
  }
}

/** Name, title, and tag for 1 box: smaller before shorter, so that a long name
 * with a long title still shows both. */
export function nodeText(name: string, title: string, max: number, tag = '') {
  const n = fit(name, 'display', [11.5, 10.5, 9.5], max, 2);
  const space = nodeH - 4 - n.lines.length * n.size * 1.16 - (tag ? 9.5 * 1.16 : 0);
  let size = 10.5;
  let t = wrap(title, 'body', size, max, 1);
  for (size of [10.5, 9.5, 8.5]) {
    t = wrap(title, 'body', size, max, Math.max(1, Math.floor(space / (size * 1.16))));
    if (!t.cut) break;
  }
  return [
    ...n.lines.map((text) => ({ text, face: 'display' as const, size: n.size })),
    ...t.lines.map((text) => ({ text, face: 'body' as const, size })),
    ...(tag ? [{ text: tag, face: 'strong' as const, size: 9.5 }] : [])
  ];
}
