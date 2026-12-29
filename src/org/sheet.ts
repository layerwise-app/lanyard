import { config } from '~/lanyard.config';
import { type Op, applyOps } from './ops';
import { indexOf } from './query';
import { type Chart, OrgError } from './types';

/** A what-if sheet is a list of moves laid over the chart. It holds no copy of
 * the chart, so it can't change it and never goes stale. */
export type SheetMove = { id: string; op: Op };

export type SheetStatus = 'open' | 'scheduled' | 'real' | 'thrown away';

export type Sheet = {
  id: string;
  name: string;
  note: string;
  by: string;
  byId: string;
  at: string;
  status: SheetStatus;
  /** The day it becomes real, or ''. */
  realOn: string;
  moves: SheetMove[];
  /** People it is shared with (member IDs and names). */
  shared: { id: string; name: string }[];
  /** Why a planned sheet didn't become real on its day. */
  held: string;
};

const allowed = new Set<Op['op']>([
  'movePerson',
  'setBoss',
  'moveTeam',
  'addTeam',
  'editTeam',
  'removeTeam',
  'addJob',
  'removeJob',
  'setTitle',
  'addDotted',
  'removeDotted'
]);

export const canBeOnSheet = (op: Op): boolean => allowed.has(op.op);

export type SheetProblem = {
  moveId: string;
  /** `stop`: this move can't be made. `note`: it can, but look first. */
  kind: 'stop' | 'note';
  say: string;
};

/** Lays a sheet over the chart as it is now. Moves that no longer fit are left
 * out and explained. */
export function laySheet(chart: Chart, moves: SheetMove[]) {
  let now = chart;
  const problems: SheetProblem[] = [];
  const said: { id: string; say: string }[] = [];
  const touched = new Set<string>();
  for (const { id, op } of moves) {
    if (!canBeOnSheet(op)) {
      problems.push({ moveId: id, kind: 'stop', say: 'This change can’t be on a sheet.' });
      continue;
    }
    const note = changedSince(chart, op, touched);
    try {
      const result = applyOps(now, [op]);
      now = result.chart;
      said.push({ id, say: result.say });
      if (note) problems.push({ moveId: id, kind: 'note', say: note });
    } catch (error) {
      if (!(error instanceof OrgError)) throw error;
      const { nameOf } = indexOf(chart);
      const who = 'id' in op ? nameOf(op.id) || chart.team[op.id]?.name : '';
      problems.push({
        moveId: id,
        kind: 'stop',
        say: `${who ? `${who}: ` : ''}${error.message}`
      });
    }
    if ('id' in op) touched.add(op.id);
  }
  return { chart: now, problems, said };
}

/** Points out that the real chart moved on after the sheet was drawn. */
function changedSince(chart: Chart, op: Op, touched: Set<string>): string {
  if (!('was' in op) || !op.was || touched.has(op.id)) return '';
  const { nameOf, managerOf, teamOf } = indexOf(chart);
  const team = (id: string) => chart.team[id]?.name ?? 'no team';
  if (op.op === 'moveTeam') {
    const now = chart.team[op.id]?.parentId ?? '';
    return op.was.parentId !== undefined && chart.team[op.id] && now !== op.was.parentId
      ? `${team(op.id)} has moved into ${now ? team(now) : 'the top level'} since this sheet was drawn.`
      : '';
  }
  if (!nameOf(op.id)) return '';
  const nowTeam = teamOf(op.id)?.id ?? '';
  if (op.was.teamId !== undefined && op.was.teamId !== nowTeam)
    return `${nameOf(op.id)} has moved to ${team(nowTeam)} since this sheet was drawn.`;
  const boss = managerOf(op.id);
  if (op.was.bossId !== undefined && op.was.bossId !== boss)
    return `${nameOf(op.id)} now reports to ${nameOf(boss) || 'nobody'}. That changed after this sheet was drawn.`;
  return '';
}

/** Everything a sheet needs to become real. Throws rather than do part of it. */
export function sheetOps(chart: Chart, moves: SheetMove[]): Op[] {
  const { problems } = laySheet(chart, moves);
  const stop = problems.find((problem) => problem.kind === 'stop');
  if (stop) throw new OrgError('sheet', stop.say);
  return moves.map((move) => move.op);
}

export type Difference = {
  bosses: { id: string; name: string; from: string; to: string }[];
  teams: { id: string; name: string; from: string; to: string }[];
  /** Teams that move as a whole, with everyone in them. */
  groups: { id: string; name: string; from: string; to: string }[];
  /** Managers over the limit, and managers whose count went up. */
  heavy: { id: string; name: string; before: number; now: number; over: boolean }[];
  empty: { id: string; name: string }[];
  leaderless: { id: string; name: string }[];
  added: string[];
  removed: string[];
};

export function compare(before: Chart, after: Chart): Difference {
  const a = indexOf(before);
  const b = indexOf(after);
  const out: Difference = {
    bosses: [],
    teams: [],
    groups: [],
    heavy: [],
    empty: [],
    leaderless: [],
    added: [],
    removed: []
  };
  for (const id of [...Object.keys(after.person), ...Object.keys(after.job)]) {
    if (!before.person[id] && !before.job[id]) {
      out.added.push(b.nameOf(id));
    } else {
      if (a.managerOf(id) !== b.managerOf(id))
        out.bosses.push({
          id,
          name: b.nameOf(id),
          from: a.nameOf(a.managerOf(id)) || b.nameOf(a.managerOf(id)) || 'nobody',
          to: b.nameOf(b.managerOf(id)) || 'nobody'
        });
      if (a.teamOf(id)?.id !== b.teamOf(id)?.id)
        out.teams.push({
          id,
          name: b.nameOf(id),
          from: a.teamOf(id)?.name ?? 'no team',
          to: b.teamOf(id)?.name ?? 'no team'
        });
    }
    const was = a.reportsOf(id).length;
    const now = b.reportsOf(id).length;
    if (now > was)
      out.heavy.push({
        id,
        name: b.nameOf(id),
        before: was,
        now,
        over: now > config.limits.reports
      });
  }
  out.heavy.sort((x, y) => y.now - x.now);
  const size = (index: typeof a, id: string) =>
    index.membersOf(id).length + (index.teamJobs.get(id)?.length ?? 0);
  const top = 'the top level';
  for (const team of Object.values(after.team)) {
    const was = before.team[team.id];
    if (was && was.parentId !== team.parentId)
      out.groups.push({ id: team.id, name: team.name, from: before.team[was.parentId]?.name ?? top, to: after.team[team.parentId]?.name ?? top });
    const hasTeams = (b.children.get(team.id) ?? []).length > 0;
    if (!size(b, team.id) && !hasTeams)
      if (!before.team[team.id] || size(a, team.id))
        out.empty.push({ id: team.id, name: team.name });
    const lead = team.leadId;
    const leadIsIn = lead && (after.person[lead] || after.job[lead]);
    const inTeam =
      leadIsIn &&
      (after.job[lead]?.teamId === team.id ||
        (b.seatsOf.get(lead) ?? []).some(
          (seat) => after.role[seat.roleId]?.teamId === team.id
        ));
    const wasInTeam =
      lead &&
      before.team[team.id]?.leadId === lead &&
      (before.job[lead]?.teamId === team.id ||
        (a.seatsOf.get(lead) ?? []).some(
          (seat) => before.role[seat.roleId]?.teamId === team.id
        ));
    if (size(b, team.id) && wasInTeam && !inTeam)
      out.leaderless.push({ id: team.id, name: team.name });
  }
  for (const id of [...Object.keys(before.person), ...Object.keys(before.job)])
    if (!after.person[id] && !after.job[id]) out.removed.push(a.nameOf(id));
  for (const team of Object.values(after.team))
    if (!before.team[team.id]) out.added.push(team.name);
  for (const team of Object.values(before.team))
    if (!after.team[team.id]) out.removed.push(team.name);
  return out;
}

/** Who to lift out on the plan, and where they were before. People in a team
 * that moves as a whole count as moved too. */
export function movedOn(before: Chart, after: Chart): { moved: Set<string>; left: Map<string, string[]> } {
  const diff = compare(before, after);
  const was = indexOf(before);
  const now = indexOf(after);
  const left = new Map<string, string[]>();
  for (const { id } of diff.teams) {
    const team = was.teamOf(id)?.id;
    if (team && after.team[team]) left.set(team, [...(left.get(team) ?? []), id]);
  }
  const whole = diff.groups.flatMap((group) => now.teamsBelow(group.id)).flatMap((team) => [...now.membersOf(team).map((person) => person.id), ...(now.teamJobs.get(team) ?? []).map((job) => job.id)]);
  return { moved: new Set([...diff.teams.map((item) => item.id), ...diff.bosses.map((item) => item.id), ...whole]), left };
}
