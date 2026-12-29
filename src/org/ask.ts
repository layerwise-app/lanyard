import { sameWords, smallWords } from './ask-words';
import { sayDay } from './dates';
import { indexOf } from './query';
import { distance, fold, words } from './text';
import type { Chart } from './types';

export type Answer = {
  id: string;
  score: number;
  /** Why this person, in a full sentence. */
  reason: string;
  /** The words they wrote, when that is the reason. */
  quote: string;
};

/** Cuts common endings, so "refunds" and "refunded" meet "refund". */
export function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return undouble(word.slice(0, -3));
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('ed')) return undouble(word.slice(0, -2));
  if (word.length > 4 && /(ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss'))
    return word.slice(0, -1);
  if (word.length > 4 && word.endsWith('e')) return word.slice(0, -1);
  return word;
}
const undouble = (word: string) =>
  /([bdgmnprt])\1$/.test(word) ? word.slice(0, -1) : word.replace(/e$/, '');

// `schedule` and `scheduling` should meet too, so stems lose a final e.
const root = (word: string) => stem(word).replace(/e$/, '');

const groups = sameWords.map((group) => group.map((item) => words(item).map(root)));

type Field = { weight: number; text: string; roots: string[]; say: (quote: string) => string; quote: boolean };

const memo = new WeakMap<Chart, { id: string; fields: Field[] }[]>();

function fieldsOf(chart: Chart) {
  let all = memo.get(chart);
  if (all) return all;
  const index = indexOf(chart);
  all = Object.values(chart.person).map((person) => {
    const first = person.name.split(' ')[0];
    const fields: Field[] = [];
    const add = (weight: number, text: string, quote: boolean, say: Field['say']) => {
      if (text) fields.push({ weight, text, roots: words(text).map(root), say, quote });
    };
    add(9, person.name, false, () => `This is ${person.name}.`);
    for (const phrase of person.ask)
      add(10, phrase, true, (quote) => `${first} wrote “${quote}” under Ask me about.`);
    add(5, person.job, true, (quote) => `From ${first}’s own words: “${quote}”`);
    for (const seat of index.seatsOf.get(person.id) ?? []) {
      const role = chart.role[seat.roleId];
      if (!role) continue;
      const team = chart.team[role.teamId];
      add(6, role.title, false, () => `${first}’s job title is ${role.title}.`);
      if (team)
        add(team.leadId === person.id ? 4 : 1.5, `${team.name}. ${team.about}`, false, () =>
          team.leadId === person.id
            ? `${first} leads ${team.name}.`
            : `${first} works in ${team.name}.`
        );
    }
    return { id: person.id, fields };
  });
  memo.set(chart, all);
  return all;
}

/** Rules, not AI: it looks for the asked words, their endings, small typos, and
 * the word list in ask-words.ts in what people wrote about themselves. */
export function ask(chart: Chart, question: string, limit = 8): Answer[] {
  const asked = [...new Set(words(question).filter((w) => !smallWords.has(w)).map(root))];
  if (!asked.length || fold(question).length < 2) return [];
  const people = fieldsOf(chart);

  // How well 1 asked word meets 1 field: exact 1, same group 0.8, typo 0.6.
  const meet = (term: string, field: Field): number => {
    let best = 0;
    for (const have of field.roots) {
      if (have === term) return 1;
      if (term.length >= 3 && have.startsWith(term)) best = Math.max(best, 0.85);
      else if (term.length >= 5 && have.length >= 4 && distance(term, have, 1) <= 1)
        best = Math.max(best, 0.6);
    }
    if (best < 0.8)
      for (const group of groups) {
        if (!group.some((item) => item.length === 1 && item[0] === term)) continue;
        if (group.some((item) => item.every((part) => field.roots.includes(part))))
          best = Math.max(best, 0.8);
      }
    return best;
  };

  const rarity = asked.map((term) => {
    let hits = 0;
    for (const person of people)
      if (person.fields.some((field) => field.weight >= 5 && meet(term, field) >= 0.6)) hits++;
    return hits ? 1 / (1 + Math.log2(hits)) : 0;
  });
  if (!rarity.some(Boolean) && !people.some((p) => p.fields.some((f) => asked.some((t) => meet(t, f)))))
    return [];

  const found: Answer[] = [];
  for (const person of people) {
    let score = 0;
    let top: { value: number; field: Field } | null = null;
    asked.forEach((term, i) => {
      let best = 0;
      let at: Field | null = null;
      for (const field of person.fields) {
        const value = field.weight * meet(term, field);
        if (value > best) {
          best = value;
          at = field;
        }
      }
      if (!at) return;
      const value = best * (0.25 + (rarity[i] ?? 0));
      score += value;
      if (!top || value > top.value) top = { value, field: at };
    });
    // Phrases that hold several of the asked words answer the question best.
    if (asked.length > 1)
      for (const field of person.fields) {
        const held = asked.filter((term) => meet(term, field) >= 0.6).length;
        if (held > 1) {
          score += held * field.weight * 0.3;
          top = { value: Infinity, field };
          break;
        }
      }
    if (!top) continue;
    const { field } = top as { field: Field };
    const quote = field.quote ? shorten(field, asked) : '';
    found.push({ id: person.id, score, reason: field.say(quote), quote });
  }
  found.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const best = found[0]?.score ?? 0;
  const answers = found.filter((item) => item.score >= best * 0.45).slice(0, limit);

  // Someone on leave still answers, and so does the person covering for them.
  const index = indexOf(chart);
  for (const answer of answers.slice()) {
    const leave = chart.person[answer.id]?.leave;
    if (!leave) continue;
    const back = leave.until ? ` until ${sayDay(leave.until)}` : '';
    answer.reason += ` On leave${back}.`;
    if (leave.cover && chart.person[leave.cover] && !answers.some((a) => a.id === leave.cover))
      answers.splice(answers.indexOf(answer) + 1, 0, {
        id: leave.cover,
        score: answer.score * 0.99,
        reason: `Covers for ${index.nameOf(answer.id)}, who is on leave${back}.`,
        quote: ''
      });
  }
  return answers;
}

/** Keeps the sentence of a long text that holds the asked words. */
function shorten(field: Field, asked: string[]): string {
  if (field.text.length < 90) return field.text;
  const parts = field.text.split(/(?<=[.!?])\s+/);
  return (
    parts.find((part) => {
      const roots = words(part).map(root);
      return asked.some((term) => roots.some((have) => have.startsWith(term)));
    }) ?? parts[0]!
  );
}
