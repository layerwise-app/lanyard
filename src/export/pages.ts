import { config } from '~/lanyard.config';
import type { Painter } from '~/draw/painter';
import { type View, drawPlan } from '~/draw/plan';
import { type PlanLayout, layoutPlan } from '~/draw/plan-layout';
import { fit } from '~/draw/text';
import { drawTree } from '~/draw/tree';
import { type TreeLayout, layoutTree } from '~/draw/tree-layout';
import { fitPlan } from '~/draw/view';
import { indexOf } from '~/org/query';
import { partOf, peopleIn, withTeams } from '~/org/part';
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

/** The whole plan first, then 1 page for each department. A department that
 * is too big for a page gets several, with whole teams on each. */
function splitPlan(whole: Sheet): Sheet[] {
  const { chart } = whole;
  const index = indexOf(chart);
  const out = [whole];
  const own = (id: string) => (index.teamSeats.get(id)?.length ?? 0) + (index.teamJobs.get(id)?.length ?? 0);
  const add = (id: string) => {
    const total = peopleIn(chart, id);
    if (!total) return;
    const team = chart.team[id]!;
    const kids = index.children.get(id) ?? [];
    const above = chart.team[team.parentId]?.name;
    const page = (inside: string[], title: string) => {
      const part = withTeams(chart, new Set(inside));
      out.push({ title, sub: `${above ? `Part of ${above}. ` : ''}${count(part)}`, chart: part });
    };
    if (total <= perPage || !kids.length) return page(index.teamsBelow(id), team.name);
    // Fill pages with whole teams, in order. The department's own room first.
    const groups: { teams: string[]; n: number }[] = [{ teams: [id], n: own(id) }];
    const alone: string[] = [];
    for (const kid of kids) {
      const n = peopleIn(chart, kid.id);
      if (n > perPage) alone.push(kid.id);
      else {
        let group = groups.at(-1)!;
        if (group.n + n > perPage) groups.push((group = { teams: [], n: 0 }));
        group.teams.push(...index.teamsBelow(kid.id));
        group.n += n;
      }
    }
    const pages = groups.filter((group) => group.n);
    pages.forEach((group, i) => page(group.teams, pages.length > 1 ? `${team.name}, part ${i + 1}` : team.name));
    alone.forEach(add);
  };
  let tops = index.children.get('') ?? [];
  if (tops.length === 1) tops = index.children.get(tops[0]!.id) ?? [];
  if (Object.keys(chart.person).length + Object.keys(chart.job).length > 12) for (const team of tops) add(team.id);
  return out;
}

/** The top levels first, then a page for each branch that didn't fit, starting
 * as high up as 1 page can hold. */
function splitTree(whole: Sheet): Sheet[] {
  const { chart } = whole;
  const index = indexOf(chart);
  const out: Sheet[] = [];
  const pageOf = (id: string): Sheet => ({ title: index.nameOf(id), sub: `${index.titleOf(id)}. ${plural(index.below(id).size, 'person', 'people')} below`, chart, root: id });
  const add = (roots: string[], sheet: Sheet) => {
    const levels: string[][] = [roots];
    while (levels.at(-1)!.length && levels.length < 60) levels.push(levels.at(-1)!.flatMap((id) => index.reportsOf(id)));
    levels.pop();
    let depth = Math.min(2, levels.length);
    let sum = levels.slice(0, depth).flat().length;
    while (depth < levels.length && sum + levels[depth]!.length <= perPage) sum += levels[depth++]!.length;
    if (depth >= levels.length) return void out.push(sheet);
    out.push({ ...sheet, levels: depth });
    const shown = new Set(levels.slice(0, depth).flat());
    const cover = (id: string) => {
      const below = index.below(id);
      if ([...below].every((item) => shown.has(item))) return;
      if (below.size < perPage) out.push(pageOf(id));
      else if (index.reportsOf(id).every((item) => shown.has(item))) index.reportsOf(id).forEach(cover);
      else add([id], pageOf(id));
    };
    for (const root of roots) index.reportsOf(root).forEach(cover);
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
      view = { k, x: (w - tree.w * k) / 2, y: margin + Math.max(0, (h - margin * 2 - tree.h * k) * 0.3) };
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
