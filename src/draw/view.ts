import { type View, faceOf, seats } from './plan';
import { type Box, type PlanLayout, type Space, allNamed, around, fitPlan } from './plan-layout';
import { type TreeLayout, nodeH, nodeW } from './tree-layout';

export function fitTree(layout: TreeLayout, w: number, h: number, margin = 24): View {
  const k = Math.min((w - margin * 2) / layout.w, (h - margin * 2) / layout.h, 1.6);
  return { k, x: (w - layout.w * k) / 2, y: Math.max(margin, (h - layout.h * k) / 2) };
}

/** The ship's shape follows the window, in a few steps so that it doesn't
 * redraw itself with every pixel. */
export const ratioFor = (w: number, h: number): number => {
  const steps = [0.5, 0.62, 0.78, 1.05, 1.35, 1.7, 2.1, 2.6];
  const ratio = w < 500 ? Math.min(phoneRatio, w / Math.max(1, h)) : w / Math.max(1, h);
  return steps.reduce((a, b) => (Math.abs(Math.log(b / ratio)) < Math.abs(Math.log(a / ratio)) ? b : a));
};

/** On a phone a ship standing up leaves its rooms the most width. */
export const phoneRatio = 0.78;

export const marginFor = (w: number) => (w < 500 ? 6 : 14);

/** Where the whole plan is seen in a window: alone, and beside or above an open
 * panel. Rounded down in steps, so that rooms don't move with every pixel. A
 * phone has too little space above a panel to ask for that. */
export const spacesFor = (w: number, h: number): Space[] => {
  const step = (value: number) => Math.max(40, Math.floor(value / 40) * 40);
  const open = w >= 1024 ? { w: w - 368, h } : { w, h: h * 0.44 };
  return [{ w, h }, ...(w < 700 ? [] : [open])].map((space) => ({ w: step(space.w), h: step(space.h), margin: marginFor(w) }));
};

/** The whole plan in the space there is, or as much of it as leaves every room
 * its name: with a panel open, or with very many teams on a phone, the plan is
 * larger than its space and starts at `at`, or else at its bow. */
export function wholePlan(layout: PlanLayout, w: number, h: number, stage: { w: number; h: number }, at?: Box): View {
  const margin = marginFor(w);
  const near = fitPlan(layout, w, h, margin);
  if (allNamed(layout, near.k)) return near;
  // The zoom without a panel first, so that opening 1 changes little.
  let k = Math.max(near.k, fitPlan(layout, stage.w, stage.h, marginFor(stage.w)).k);
  while (!allNamed(layout, k) && k < 1.2) k *= 1.04;
  const extra = around(layout.tall);
  const along = (space: number, size: number, before: number, after: number, middle: number) => {
    const first = margin + before * k;
    const last = space - margin - (size + after) * k;
    // In the middle if it fits, or else no further than its edges.
    return last >= first ? (first + last) / 2 : Math.max(last, Math.min(first, space / 2 - middle * k));
  };
  return {
    k,
    x: along(w, layout.w, extra.l, extra.r, at ? at.x + at.w / 2 : layout.tall ? layout.w / 2 : layout.w),
    y: along(h, layout.h, extra.t, extra.b, at ? at.y + at.h / 2 : layout.tall ? 0 : layout.h / 2)
  };
}

/** Brings these people into view together, away from the edges and from the
 * buttons on the right. Places shift a little with the zoom, so each zoom is
 * measured for itself. */
export function frame(layout: PlanLayout | TreeLayout, ids: string[], w: number, h: number, least: number): View | null {
  const wanted = new Set(ids);
  const boxesAt = (k: number): Box[] => {
    if ('nodes' in layout) return layout.nodes.filter((node) => wanted.has(node.id)).map((node) => ({ x: node.x * k, y: node.y * k, w: nodeW * k, h: nodeH * k }));
    return layout.rooms.flatMap((room) =>
      room.spots.some((spot) => wanted.has(spot.id))
        ? seats(room, { k, x: 0, y: 0 })
            .filter((place) => wanted.has(place.spot.id) && (place.spot.kind === 'person' || place.spot.kind === 'job'))
            .map((place) => {
              // Lit people are drawn at least 30 px wide.
              const face = faceOf(place);
              const more = Math.max(0, 30 - face.size) / 2;
              return { x: face.x - more, y: face.y - more, w: face.size + more * 2, h: face.size + more * 2 };
            })
        : []
    );
  };
  // Above and below there is space for a name.
  const pad = { l: 10, r: 60, t: 24, b: 26 };
  const space = { w: w - pad.l - pad.r, h: h - pad.t - pad.b };
  for (let k = Math.max(1.1, least); ; k *= 0.95) {
    const boxes = boxesAt(k);
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    const wide = Math.max(...boxes.map((b) => b.x + b.w)) - x;
    const high = Math.max(...boxes.map((b) => b.y + b.h)) - y;
    if ((wide > space.w || high > space.h) && k > least) continue;
    return { k, x: pad.l + (space.w - wide) / 2 - x, y: pad.t + (space.h - high) / 2 - y };
  }
}
