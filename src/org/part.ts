import { indexOf } from './query';
import type { Chart } from './types';

/** 1 team and everything in it, as a chart of its own. */
export const partOf = (chart: Chart, teamId: string): Chart =>
  chart.team[teamId] ? withTeams(chart, new Set(indexOf(chart).teamsBelow(teamId))) : chart;

/** Only these teams. They keep the floor colors they have on the whole plan. */
export function withTeams(chart: Chart, inside: Set<string>): Chart {
  const index = indexOf(chart);
  const out: Chart = { ...chart, person: {}, team: {}, role: {}, seat: {}, job: {}, line: {} };
  for (const id of inside) {
    const team = chart.team[id]!;
    const floor = [...index.teamPath(id)].reverse().find((item) => item.floor)?.floor ?? '';
    out.team[id] = { ...team, floor, parentId: inside.has(team.parentId) ? team.parentId : '' };
  }
  for (const role of Object.values(chart.role)) if (inside.has(role.teamId)) out.role[role.id] = role;
  for (const seat of Object.values(chart.seat)) {
    if (!out.role[seat.roleId]) continue;
    out.seat[seat.id] = seat;
    out.person[seat.personId] = chart.person[seat.personId]!;
  }
  // Someone who only has a second role here still needs a main seat.
  for (const id of Object.keys(out.person)) {
    const seats = Object.values(out.seat).filter((seat) => seat.personId === id);
    if (!seats.some((seat) => seat.main)) out.seat[seats[0]!.id] = { ...seats[0]!, main: true };
  }
  for (const job of Object.values(chart.job)) if (inside.has(job.teamId)) out.job[job.id] = job;
  const here = (id: string) => Boolean(out.person[id] || out.job[id]);
  for (const line of Object.values(chart.line)) if (here(line.from) && here(line.to)) out.line[line.id] = line;
  return out;
}

export const peopleIn = (chart: Chart, teamId: string): number => {
  const index = indexOf(chart);
  return index.teamsBelow(teamId).reduce((sum, id) => sum + (index.teamSeats.get(id)?.length ?? 0) + (index.teamJobs.get(id)?.length ?? 0), 0);
};
