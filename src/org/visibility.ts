import { config } from '~/lanyard.config';
import type { Op } from './ops';
import { indexOf } from './query';
import {
  type Chart,
  type Change,
  type FieldKey,
  type Level,
  type Patch,
  type Person,
  type Viewer,
  companyOf,
  emptyChart,
  fieldKeys
} from './types';

export const levelOf = (chart: Chart, field: FieldKey): Level =>
  chart.level[field]?.level ?? config.levels[field];

const nothing: Partial<Record<FieldKey, unknown>> = {
  ask: [],
  languages: [],
  leave: null
};

/** Fields of `id` this viewer may not see. The 1 place that decides. */
export function hiddenFields(chart: Chart, viewer: Viewer, id: string, team?: Set<string>): Set<string> {
  const hidden = new Set<string>();
  if (viewer.role === 'admin') return hidden;
  const own = viewer.personId !== '' && viewer.personId === id;
  const theirs =
    viewer.role === 'manager' &&
    viewer.personId !== '' &&
    (team ?? indexOf(chart).below(viewer.personId)).has(id);
  for (const field of fieldKeys) {
    const level = levelOf(chart, field);
    if (level === 'everyone') continue;
    if (level === 'managers' && (own || theirs)) continue;
    hidden.add(field);
    if (field === 'photo') hidden.add('photoAlt');
  }
  return hidden;
}

/** The chart with every field this viewer may not see taken out. Everything
 * the server sends goes through here. */
export function redact(chart: Chart, viewer: Viewer, rules: Chart = chart): Chart {
  if (viewer.role === 'admin') return chart;
  const team = viewer.personId ? indexOf(rules).below(viewer.personId) : new Set<string>();
  const person: Chart['person'] = {};
  for (const [id, record] of Object.entries(chart.person)) {
    const hidden = hiddenFields(rules, viewer, id, team);
    person[id] = hidden.size ? (strip(record, hidden) as Person) : record;
  }
  return { ...chart, person };
}

function strip(record: Record<string, unknown>, hidden: Set<string>) {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record))
    out[key] = hidden.has(key) ? (nothing[key as FieldKey] ?? (key === 'leave' ? null : '')) : value;
  return out;
}

/** A change without the fields this viewer may not see, or null if nothing
 * is left of it. */
export function redactChange(chart: Chart, viewer: Viewer, change: Change): Change | null {
  if (viewer.role === 'admin') return change;
  const drop = (values: Patch['a'], hidden: Set<string>) =>
    values &&
    Object.fromEntries(Object.entries(values).filter(([key]) => !hidden.has(key)));
  let lost = false;
  const patches: Patch[] = [];
  for (const patch of change.patches) {
    if (patch.t !== 'person') {
      patches.push(patch);
      continue;
    }
    const hidden = hiddenFields(chart, viewer, patch.id);
    const next = { ...patch, a: drop(patch.a, hidden), b: drop(patch.b, hidden) };
    const keys = Object.keys({ ...patch.a, ...patch.b });
    if (keys.some((key) => hidden.has(key))) lost = true;
    if (Object.keys({ ...next.a, ...next.b }).length) patches.push(next);
  }
  if (!patches.length) return null;
  // The summary can name a hidden field, so it is written again without it.
  const only = change.patches.length === 1 && change.patches[0]!.b && change.patches[0]!.a;
  const say =
    lost && only
      ? `Changed ${chart.person[change.patches[0]!.id]?.name ?? 'a person'}`
      : change.say;
  return { ...change, patches, say };
}

/** What a member may write about themselves. */
export const ownFields: (keyof Person)[] = [
  'job',
  'ask',
  'hours',
  'place',
  'languages',
  'phone',
  'birthday',
  'photo',
  'photoAlt'
];

/** What a manager may also write about the people below them. */
const managerFields: (keyof Person)[] = [
  ...ownFields,
  'name',
  'kind',
  'start',
  'email',
  'leave',
  'meet'
];

/** Whether this viewer may make this change to the real chart. */
export function mayDo(chart: Chart, viewer: Viewer, op: Op): boolean {
  if (viewer.role === 'admin') return true;
  if (!viewer.personId || !('id' in op)) return false;
  const index = indexOf(chart);
  const theirs = viewer.role === 'manager' && index.below(viewer.personId).has(op.id);
  if (op.op === 'editPerson') {
    const own = op.id === viewer.personId;
    if (!own && !theirs) return false;
    const fields = theirs ? managerFields : ownFields;
    const hidden = hiddenFields(chart, viewer, op.id);
    return Object.keys(op.set).every(
      (key) => fields.includes(key as keyof Person) && !hidden.has(key)
    );
  }
  if (op.op === 'setTitle') return theirs;
  if (op.op === 'editTeam')
    return (
      viewer.role === 'manager' &&
      chart.team[op.id]?.leadId === viewer.personId &&
      Object.keys(op.set).every((key) => key === 'about')
    );
  return false;
}

/** For a link given to outsiders: names, job titles, and the chosen teams. A
 * new chart is built from nothing, so no other field can come along. */
export function outsideChart(chart: Chart, teamIds: string[]): Chart {
  const out = emptyChart(companyOf(chart).name);
  const chosen = new Set(teamIds.filter((id) => chart.team[id]));
  const index = indexOf(chart);
  const blank = { job: '', ask: [], place: '', hours: '', start: '', languages: [], email: '', phone: '', birthday: '', leave: null, employeeId: '', photo: '', photoAlt: '', meet: [], kind: 'employee' as const };
  for (const role of Object.values(chart.role))
    if (chosen.has(role.teamId)) out.role[role.id] = { id: role.id, teamId: role.teamId, title: role.title };
  for (const seat of Object.values(chart.seat)) {
    if (!out.role[seat.roleId]) continue;
    const person = chart.person[seat.personId]!;
    out.person[person.id] ??= { ...blank, id: person.id, name: person.name };
    out.seat[seat.id] = { ...seat };
  }
  // Someone whose main role is in a team that isn't shown still needs 1 seat.
  for (const id of Object.keys(out.person)) {
    const seats = Object.values(out.seat).filter((seat) => seat.personId === id);
    if (!seats.some((seat) => seat.main)) out.seat[seats[0]!.id] = { ...seats[0]!, main: true };
  }
  for (const id of chosen) {
    const team = chart.team[id]!;
    const parent = index.teamPath(id).slice(0, -1).reverse().find((t) => chosen.has(t.id));
    out.team[id] = {
      id,
      name: team.name,
      parentId: parent?.id ?? '',
      leadId: out.person[team.leadId] ? team.leadId : '',
      about: '',
      order: team.order,
      floor: team.floor,
      interim: ''
    };
  }
  for (const line of Object.values(chart.line)) {
    if (line.kind !== 'main' || !out.person[line.from]) continue;
    // Skip over bosses that aren't shown, up to the next one that is.
    const boss = index.chainUp(line.from).find((id) => out.person[id]);
    if (boss) out.line[line.id] = { id: line.id, from: line.from, to: boss, kind: 'main', note: '' };
  }
  return out;
}
