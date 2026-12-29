import type { PlanLayout } from './plan-layout';
import type { TreeLayout } from './tree-layout';
import type { View } from './plan';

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
