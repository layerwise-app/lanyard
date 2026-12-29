import type { Chart, Job, Line, Person, Role, Seat, Team } from './types';

/** Read-only lookups over a chart. Built once per chart and cached. */
export type Index = ReturnType<typeof build>;

const cache = new WeakMap<Chart, Index>();

export function indexOf(chart: Chart): Index {
  let index = cache.get(chart);
  if (!index) cache.set(chart, (index = build(chart)));
  return index;
}

const push = <V>(map: Map<string, V[]>, key: string, value: V) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

const byOrder = (a: { order: number }, b: { order: number }) =>
  a.order - b.order;

function build(chart: Chart) {
  const main = new Map<string, Line>();
  const reports = new Map<string, string[]>();
  const dotted = new Map<string, Line[]>();
  const dottedReports = new Map<string, Line[]>();
  for (const line of Object.values(chart.line)) {
    if (line.kind === 'main') {
      main.set(line.from, line);
      push(reports, line.to, line.from);
    } else {
      push(dotted, line.from, line);
      push(dottedReports, line.to, line);
    }
  }
  const seatsOf = new Map<string, Seat[]>();
  const teamSeats = new Map<string, Seat[]>();
  for (const seat of Object.values(chart.seat)) {
    push(seatsOf, seat.personId, seat);
    const role = chart.role[seat.roleId];
    if (role) push(teamSeats, role.teamId, seat);
  }
  for (const list of seatsOf.values())
    list.sort((a, b) => Number(b.main) - Number(a.main) || a.order - b.order);
  const teamJobs = new Map<string, Job[]>();
  for (const job of Object.values(chart.job)) push(teamJobs, job.teamId, job);
  const children = new Map<string, Team[]>();
  for (const team of Object.values(chart.team))
    push(children, chart.team[team.parentId] ? team.parentId : '', team);
  for (const list of children.values()) list.sort(byOrder);
  const leads = new Map<string, Team[]>();
  for (const team of Object.values(chart.team))
    if (team.leadId) push(leads, team.leadId, team);
  for (const [teamId, list] of teamSeats) {
    const lead = chart.team[teamId]?.leadId;
    list.sort(
      (a, b) =>
        Number(b.personId === lead) - Number(a.personId === lead) || byOrder(a, b)
    );
  }
  for (const list of teamJobs.values()) list.sort(byOrder);

  const mainSeat = (id: string): Seat | undefined => seatsOf.get(id)?.[0];
  const roleOf = (id: string): Role | undefined => {
    const seat = mainSeat(id);
    return seat && chart.role[seat.roleId];
  };
  const titleOf = (id: string): string =>
    chart.job[id]?.title ?? roleOf(id)?.title ?? '';
  const teamOf = (id: string): Team | undefined =>
    chart.team[chart.job[id]?.teamId ?? roleOf(id)?.teamId ?? ''];
  const nameOf = (id: string): string =>
    chart.person[id]?.name ??
    (chart.job[id] ? `Open: ${chart.job[id].title}` : '');
  const managerOf = (id: string): string => main.get(id)?.to ?? '';
  const reportsOf = (id: string): string[] => reports.get(id) ?? [];

  /** Everyone below `id` on main lines, at any depth. */
  const below = (id: string): Set<string> => {
    const seen = new Set<string>();
    const queue = [id];
    while (queue.length) {
      for (const next of reportsOf(queue.pop()!)) {
        if (seen.has(next) || next === id) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    return seen;
  };
  const chainUp = (id: string): string[] => {
    const out: string[] = [];
    const seen = new Set([id]);
    for (let at = managerOf(id); at && !seen.has(at); at = managerOf(at)) {
      seen.add(at);
      out.push(at);
    }
    return out;
  };
  const teamPath = (teamId: string): Team[] => {
    const out: Team[] = [];
    const seen = new Set<string>();
    for (let t = chart.team[teamId]; t && !seen.has(t.id); t = chart.team[t.parentId]) {
      seen.add(t.id);
      out.unshift(t);
    }
    return out;
  };
  const teamsBelow = (teamId: string): string[] => {
    const out = [teamId];
    for (let i = 0; i < out.length; i++)
      for (const child of children.get(out[i]!) ?? [])
        if (!out.includes(child.id)) out.push(child.id);
    return out;
  };
  const membersOf = (teamId: string): Person[] =>
    (teamSeats.get(teamId) ?? [])
      .map((seat) => chart.person[seat.personId])
      .filter((person): person is Person => Boolean(person));
  const tzOf = (person: Person): string =>
    chart.company.company?.places.find((place) => place.name === person.place)
      ?.tz ?? '';

  return {
    chart,
    main,
    dotted,
    dottedReports,
    seatsOf,
    teamSeats,
    teamJobs,
    children,
    leads,
    mainSeat,
    roleOf,
    titleOf,
    teamOf,
    nameOf,
    managerOf,
    reportsOf,
    below,
    chainUp,
    teamPath,
    teamsBelow,
    membersOf,
    tzOf,
    roots: [...Object.keys(chart.person), ...Object.keys(chart.job)].filter(
      (id) => !managerOf(id)
    )
  };
}

/** Finds a circle in reporting lines, as IDs in order, or null. */
export function findCircle(lines: Iterable<{ from: string; to: string }>): string[] | null {
  const up = new Map<string, string[]>();
  for (const line of lines) push(up, line.from, line.to);
  const done = new Set<string>();
  for (const start of up.keys()) {
    if (done.has(start)) continue;
    const path: string[] = [];
    const onPath = new Set<string>();
    const stack: { id: string; next: number }[] = [{ id: start, next: 0 }];
    path.push(start);
    onPath.add(start);
    while (stack.length) {
      const top = stack[stack.length - 1]!;
      const targets = up.get(top.id) ?? [];
      if (top.next >= targets.length) {
        done.add(top.id);
        onPath.delete(top.id);
        path.pop();
        stack.pop();
        continue;
      }
      const to = targets[top.next++]!;
      if (onPath.has(to)) return path.slice(path.indexOf(to));
      if (done.has(to)) continue;
      stack.push({ id: to, next: 0 });
      path.push(to);
      onPath.add(to);
    }
  }
  return null;
}
