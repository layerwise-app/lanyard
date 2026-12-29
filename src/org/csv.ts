import { columnNames } from './import/columns';
import { toCsv } from './import/table';
import { indexOf } from './query';
import type { Chart } from './types';

/** A single phrase with a comma in it ends in a semicolon, so it stays whole. */
const phrases = (items: string[]): string =>
  items.length === 1 && items[0]!.includes(',') ? `${items[0]};` : items.join('; ');

/** The whole chart (or 1 team and everything in it) as a list. Lanyard can
 * read this file again without losing anything in it. */
export function chartCsv(chart: Chart, teamId = ''): string {
  const index = indexOf(chart);
  const teams = teamId ? new Set(index.teamsBelow(teamId)) : null;
  const inTeams = (id: string) => !teams || teams.has(index.teamOf(id)?.id ?? '');
  const names = new Map<string, number>();
  for (const person of Object.values(chart.person))
    names.set(person.name, (names.get(person.name) ?? 0) + 1);
  // A boss with a shared name is written by email or ID, so it stays clear.
  const boss = (id: string): string => {
    const person = chart.person[id];
    if (!person) return '';
    return names.get(person.name) === 1 ? person.name : person.email || person.employeeId || person.name;
  };
  const n = columnNames;
  const rows: string[][] = [
    [n.name, n.title, n.team, n.boss, n.dotted, n.email, n.employeeId, n.place, n.start, n.phone, n.birthday, n.kind, n.hours, n.languages, n.ask, n.job]
  ];
  const path = (id: string) =>
    index.teamPath(index.teamOf(id)?.id ?? '').map((team) => team.name).join(' > ');
  for (const person of Object.values(chart.person)) {
    if (!inTeams(person.id)) continue;
    rows.push([
      person.name,
      index.titleOf(person.id),
      path(person.id),
      boss(index.managerOf(person.id)),
      boss(index.dotted.get(person.id)?.[0]?.to ?? ''),
      person.email,
      person.employeeId,
      person.place,
      person.start,
      person.phone,
      person.birthday,
      person.kind,
      person.hours,
      phrases(person.languages),
      phrases(person.ask),
      person.job
    ]);
  }
  for (const job of Object.values(chart.job))
    if (inTeams(job.id))
      rows.push(['Open', job.title, path(job.id), boss(index.managerOf(job.id)), ...Array<string>(12).fill('')]);
  return toCsv(rows);
}
