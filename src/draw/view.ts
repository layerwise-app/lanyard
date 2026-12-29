import { type View, faceOf, seats } from './plan';
import type { Box, PlanLayout } from './plan-layout';
import { type TreeLayout, nodeH, nodeW } from './tree-layout';

/** Fits a drawing into a space, with room for the lines around the ship. */
export function fitPlan(layout: PlanLayout, w: number, h: number, margin = 14): View {
  const extra = layout.tall
    ? { l: 20, r: 74, t: 16, b: 26 }
    : { l: 24, r: 24, t: 24, b: 78 };
  const worldW = layout.w + extra.l + extra.r;
  const worldH = layout.h + extra.t + extra.b;
  const k = Math.min((w - margin * 2) / worldW, (h - margin * 2) / worldH);
  return {
    k,
    x: (w - worldW * k) / 2 + extra.l * k,
    y: (h - worldH * k) / 2 + extra.t * k
  };
}

export function fitTree(layout: TreeLayout, w: number, h: number, margin = 24): View {
  const k = Math.min((w - margin * 2) / layout.w, (h - margin * 2) / layout.h, 1.6);
  return { k, x: (w - layout.w * k) / 2, y: Math.max(margin, (h - layout.h * k) / 2) };
}

/** The ship's shape follows the window, in a few steps so that it doesn't
 * redraw itself with every pixel. */
export const ratioFor = (w: number, h: number): number => {
  const steps = [0.5, 0.62, 0.78, 1.05, 1.35, 1.7, 2.1, 2.6];
  // On a phone a ship standing up leaves its rooms the most width.
  const ratio = w < 500 ? Math.min(0.78, w / Math.max(1, h)) : w / Math.max(1, h);
  return steps.reduce((a, b) => (Math.abs(Math.log(b / ratio)) < Math.abs(Math.log(a / ratio)) ? b : a));
};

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
