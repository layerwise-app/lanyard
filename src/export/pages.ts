import { config } from '~/lanyard.config';
import type { Painter } from '~/draw/painter';
import { type View, drawPlan } from '~/draw/plan';
import { type PlanLayout, layoutPlan } from '~/draw/plan-layout';
import { fit } from '~/draw/text';
import { drawTree } from '~/draw/tree';
import { type TreeLayout, layoutTree } from '~/draw/tree-layout';
import { fitPlan } from '~/draw/view';
import { indexOf } from '~/org/query';
import { partOf, peopleIn } from '~/org/part';
import { plural } from '~/org/text';
import { type Chart, companyOf } from '~/org/types';

export type Wanted = {
  chart: Chart;
  mode: 'plan' | 'tree';
  /** Only this team and everything in it. */
  teamId: string;
  several: boolean;
  /** Width over height of the paper. */
  aspect: number;
  /** "December 29, 2026", and what else the reader must know. */
  note: string;
};

/** 1 page in its own units. Whoever draws it scales it to the paper, so all
 * text on all papers breaks the same way. */
export type PageDrawing = {
  title: string;
  sub: string;
  note: string;
  number: string;
  chart: Chart;
  w: number;
  h: number;
  /** Height of the title block; everything in it follows `u`. */
  head: number;
  u: number;
  view: View;
  plan?: PlanLayout;
  tree?: TreeLayout;
};

/** At this zoom a place on the plan shows the whole name and job title. */
const planZoom = 1.16;
const treeZoom = 0.92;
/** More people than this on 1 page get too small to read on paper. */
const perPage = 32;

type Sheet = { title: string; sub: string; chart: Chart; root?: string; levels?: number };

export function makePages(wanted: Wanted): PageDrawing[] {
  const { mode, several } = wanted;
  const chart = wanted.teamId ? partOf(wanted.chart, wanted.teamId) : wanted.chart;
  const name = wanted.teamId ? `${wanted.chart.team[wanted.teamId]?.name}` : companyOf(chart).name;
  const sub = `${wanted.teamId ? `${companyOf(chart).name}. ` : ''}${count(chart)}`;
  const whole: Sheet = { title: name, sub, chart };
  const sheets = !several ? [whole] : mode === 'tree' ? splitTree(whole) : splitPlan(whole);
  return sheets.map((sheet, i) => lay(sheet, wanted, sheets.length > 1 ? `${i + 1} of ${sheets.length}` : ''));
}

const count = (chart: Chart) => {
  const jobs = Object.keys(chart.job).length;
  return `${plural(Object.keys(chart.person).length, 'person', 'people')}, ${plural(Object.keys(chart.team).length, 'team')}${jobs ? `, ${plural(jobs, 'open job')}` : ''}`;
};

/** The whole plan first, then 1 page for each department. Departments that
 * are too big for a page are followed by a page for each of their teams. */
function splitPlan(whole: Sheet): Sheet[] {
  const { chart } = whole;
  const index = indexOf(chart);
  const out = [whole];
  const add = (parent: string) => {
    let kids = index.children.get(parent) ?? [];
    if (!parent && kids.length === 1) kids = index.children.get(kids[0]!.id) ?? [];
    for (const team of kids) {
      const n = peopleIn(chart, team.id);
      if (!n) continue;
      const path = index.teamPath(team.id).slice(0, -1).map((item) => item.name);
      const part = partOf(chart, team.id);
      out.push({ title: team.name, sub: `${path.length ? `Part of ${path.at(-1)}. ` : ''}${count(part)}`, chart: part });
      if (n > perPage) add(team.id);
    }
  };
  if (Object.keys(chart.person).length + Object.keys(chart.job).length > 12) add('');
  return out;
}

/** The top levels first. Everyone whose people didn't fit gets a page. */
function splitTree(whole: Sheet): Sheet[] {
  const { chart } = whole;
  const index = indexOf(chart);
  const out: Sheet[] = [];
  const add = (roots: string[], sheet: Sheet) => {
    const levels: string[][] = [roots];
    while (levels.at(-1)!.length && levels.length < 60) levels.push(levels.at(-1)!.flatMap((id) => index.reportsOf(id)));
    levels.pop();
    let depth = Math.min(2, levels.length);
    let sum = levels.slice(0, depth).flat().length;
    while (depth < levels.length && sum + levels[depth]!.length <= perPage) sum += levels[depth++]!.length;
    if (depth >= levels.length) return void out.push(sheet);
    out.push({ ...sheet, levels: depth });
    for (const id of levels[depth - 1]!) {
      if (!index.reportsOf(id).length) continue;
      const below = index.below(id).size;
      add([id], { title: index.nameOf(id), sub: `${index.titleOf(id)}. ${plural(below, 'person', 'people')} below`, chart, root: id });
    }
  };
  add(index.roots, whole);
  return out;
}

function lay(sheet: Sheet, { mode, aspect, note }: Wanted, number: string): PageDrawing {
  let w = 1100;
  const headShare = 0.066;
  const ratio = w / (w / aspect - w * headShare);
  const target = mode === 'plan' ? planZoom : treeZoom;
  let plan: PlanLayout | undefined;
  let tree: TreeLayout | undefined;
  let view: View = { k: 1, x: 0, y: 0 };
  if (mode === 'plan') plan = layoutPlan(sheet.chart, ratio);
  else tree = layoutTree(sheet.chart, { ratio, ...(sheet.root && { root: sheet.root }), ...(sheet.levels && { levels: sheet.levels }) });
  for (let round = 0; round < 3; round++) {
    const head = w * headShare;
    const h = w / aspect - head;
    const margin = w * 0.018;
    if (plan) view = fitPlan(plan, w, h, margin);
    else if (tree) {
      const k = Math.min((w - margin * 2) / tree.w, (h - margin * 2) / tree.h, 1.7);
      view = { k, x: (w - tree.w * k) / 2, y: margin + Math.max(0, (h - margin * 2 - tree.h * k) * 0.35) };
    }
    if (view.k >= target * 0.995) break;
    w *= target / view.k;
  }
  const head = w * headShare;
  return { title: sheet.title, sub: sheet.sub, note, number, chart: sheet.chart, w, h: w / aspect, head, u: w / 1100, view: { ...view, y: view.y + head }, ...(plan && { plan }), ...(tree && { tree }) };
}

const { navy, white, fog } = config.colors;

export function drawPage(p: Painter, page: PageDrawing) {
  const { w, h, head, u, view, chart } = page;
  p.rect(0, 0, w, h, { fill: page.plan ? fog : white });
  p.rect(0, 0, w, head, { fill: navy });
  const pad = 18 * u;
  const title = fit(page.title, 'display', [25 * u, 21 * u, 17 * u], w * 0.52, 1);
  p.text(title.lines[0] ?? '', pad, head / 2 + title.size * 0.35, 'display', title.size, white);
  p.text(page.sub, w - pad, head / 2 - 3 * u, 'strong', 12 * u, white, 'right');
  p.text([page.note, page.number].filter(Boolean).join('  |  '), w - pad, head / 2 + 14 * u, 'body', 12 * u, white, 'right');
  if (page.plan) drawPlan(p, chart, page.plan, view);
  if (page.tree) drawTree(p, chart, page.tree, view);
}
