import { indexOf } from './query';
import { distance, fold, words } from './text';
import type { Chart, Person, PersonKind } from './types';

export type Filters = {
  q?: string;
  team?: string;
  place?: string;
  kind?: PersonKind;
  language?: string;
};

const memo = new WeakMap<Chart, Map<string, string[]>>();

function wordsFor(chart: Chart, person: Person): string[] {
  let all = memo.get(chart);
  if (!all) memo.set(chart, (all = new Map()));
  let list = all.get(person.id);
  if (!list) {
    const { titleOf, teamOf } = indexOf(chart);
    list = [
      ...words(person.name),
      ...words(titleOf(person.id)),
      ...words(teamOf(person.id)?.name ?? ''),
      ...words(person.place),
      ...words(person.email.split('@')[0] ?? '')
    ];
    all.set(person.id, list);
  }
  return list;
}

/** 0 for no match, higher for closer. Forgives 1 typo in 4 letters, 2 in 8. */
export function matchPerson(chart: Chart, person: Person, query: string): number {
  const asked = words(query);
  if (!asked.length) return 1;
  const have = wordsFor(chart, person);
  const names = words(person.name).length;
  let score = 0;
  for (const term of asked) {
    let best = 0;
    have.forEach((word, i) => {
      const own = i < names ? 2 : 1;
      if (word === term) best = Math.max(best, 4 * own);
      else if (word.startsWith(term)) best = Math.max(best, 3 * own);
      else if (term.length >= 4 && word.includes(term)) best = Math.max(best, 1.5 * own);
      else if (term.length >= 4) {
        const max = term.length >= 8 ? 2 : 1;
        const near = Math.min(
          distance(term, word, max),
          // Typing goes left to right, so a typo in an unfinished word counts.
          word.length > term.length ? distance(term, word.slice(0, term.length), max) : 9
        );
        if (near <= max) best = Math.max(best, 1.2 * own - near * 0.2);
      }
    });
    if (!best) return 0;
    score += best;
  }
  return score;
}

export function searchPeople(chart: Chart, filters: Filters): Person[] {
  const index = indexOf(chart);
  const teams = filters.team ? new Set(index.teamsBelow(filters.team)) : null;
  const place = filters.place && fold(filters.place);
  const language = filters.language && fold(filters.language);
  const scored: { person: Person; score: number }[] = [];
  for (const person of Object.values(chart.person)) {
    if (filters.kind && person.kind !== filters.kind) continue;
    if (place && fold(person.place) !== place) continue;
    if (language && !person.languages.some((item) => fold(item) === language)) continue;
    if (
      teams &&
      !(index.seatsOf.get(person.id) ?? []).some((seat) =>
        teams.has(chart.role[seat.roleId]?.teamId ?? '')
      )
    )
      continue;
    const score = filters.q ? matchPerson(chart, person, filters.q) : 1;
    if (score) scored.push({ person, score });
  }
  scored.sort(
    (a, b) => b.score - a.score || fold(a.person.name).localeCompare(fold(b.person.name))
  );
  return scored.map((item) => item.person);
}
