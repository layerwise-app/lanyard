import { indexOf } from './query';
import type { Chart } from './types';

export type Step = {
  from: string;
  to: string;
  how: 'up' | 'down' | 'dotted-up' | 'dotted-down' | 'team';
  say: string;
};

const costs = { up: 1, down: 1, 'dotted-up': 1.1, 'dotted-down': 1.1, team: 1.2 };

/** The shortest way between 2 people over bosses, dotted lines, and shared
 * teams, or null when nothing joins them. */
export function chain(chart: Chart, from: string, to: string): Step[] | null {
  const index = indexOf(chart);
  if (!index.nameOf(from) || !index.nameOf(to)) return null;
  if (from === to) return [];
  const teamsOf = (id: string): string[] => {
    const job = chart.job[id];
    if (job) return [job.teamId];
    return (index.seatsOf.get(id) ?? []).map((seat) => chart.role[seat.roleId]!.teamId);
  };
  const best = new Map<string, number>([[from, 0]]);
  const via = new Map<string, { from: string; how: Step['how']; team: string }>();
  const open = new Set([from]);
  const doneTeams = new Set<string>();
  while (open.size) {
    let at = '';
    for (const id of open) if (!at || best.get(id)! < best.get(at)!) at = id;
    open.delete(at);
    if (at === to) break;
    const reach = (id: string, how: Step['how'], team = '') => {
      if (!id || id === at) return;
      const cost = best.get(at)! + costs[how];
      if (cost >= (best.get(id) ?? Infinity)) return;
      best.set(id, cost);
      via.set(id, { from: at, how, team });
      open.add(id);
    };
    reach(index.managerOf(at), 'up');
    for (const id of index.reportsOf(at)) reach(id, 'down');
    for (const line of index.dotted.get(at) ?? []) reach(line.to, 'dotted-up');
    for (const line of index.dottedReports.get(at) ?? []) reach(line.from, 'dotted-down');
    for (const team of teamsOf(at)) {
      // The first person reached in a team reaches everyone in it cheapest.
      if (doneTeams.has(team)) continue;
      doneTeams.add(team);
      for (const seat of index.teamSeats.get(team) ?? []) reach(seat.personId, 'team', team);
      for (const job of index.teamJobs.get(team) ?? []) reach(job.id, 'team', team);
    }
  }
  if (!via.has(to)) return null;
  const steps: Step[] = [];
  for (let id = to; id !== from; ) {
    const step = via.get(id)!;
    const a = index.nameOf(step.from);
    const b = index.nameOf(id);
    const team = chart.team[step.team]?.name ?? '';
    steps.unshift({
      from: step.from,
      to: id,
      how: step.how,
      say: {
        up: `${a} reports to ${b}.`,
        down: `${b} reports to ${a}.`,
        'dotted-up': `${a} also reports to ${b}, on a dotted line.`,
        'dotted-down': `${b} also reports to ${a}, on a dotted line.`,
        team: `${a} and ${b} work side by side in ${team}.`
      }[step.how]
    });
    id = step.from;
  }
  return steps;
}

/** The whole way in 1 sentence. */
export function sayChain(chart: Chart, from: string, to: string, steps: Step[] | null): string {
  const { nameOf } = indexOf(chart);
  if (!steps) return `Nothing joins ${nameOf(from)} and ${nameOf(to)} in this chart yet.`;
  if (!steps.length) return 'Choose 2 different people.';
  const between = steps.slice(0, -1).map((step) => nameOf(step.to));
  if (!between.length) return steps[0]!.say;
  if (steps.length === 2 && steps[0]!.how === 'up' && steps[1]!.how === 'down')
    return `${nameOf(from)} and ${nameOf(to)} have the same boss: ${between[0]}.`;
  return `${nameOf(from)} reaches ${nameOf(to)} in ${steps.length} steps, through ${between.join(', then ')}.`;
}
