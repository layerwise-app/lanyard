import { config } from '~/lanyard.config';
import { checkChart } from './draft';
import { cleanPerson } from './ops';
import { canBeOnSheet } from './sheet';
import type { SheetMove } from './sheet';
import { cleanText } from './text';
import {
  type Change,
  type Chart,
  OrgError,
  type Patch,
  type Person,
  type TableName,
  type Tables,
  emptyChart,
  fieldKeys,
  tableNames
} from './types';

type Loose = Record<string, unknown>;

const id = (value: unknown): string => {
  const text = String(value ?? '');
  return /^[A-Za-z0-9_-]{0,60}$/.test(text) ? text : '';
};
const order = (value: unknown): number =>
  Number.isFinite(Number(value)) ? Math.trunc(Math.max(-1e6, Math.min(1e6, Number(value)))) : 0;
const day = (value: unknown): string =>
  /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : '';
const text = (max: number) => (value: unknown) => cleanText(value, max);

const { limits } = config;
const fields: { [K in Exclude<TableName, 'person'>]: Record<keyof Tables[K], (value: unknown) => unknown> } = {
  company: {
    id: () => 'company',
    name: text(80),
    places: (value) =>
      (Array.isArray(value) ? (value as Loose[]) : [])
        .slice(0, 60)
        .map((place) => ({ name: cleanText(place?.name, 80), tz: cleanText(place?.tz, 60) }))
        .filter((place) => place.name)
  },
  team: {
    id, name: text(limits.text.team), parentId: id, leadId: id, about: text(limits.text.job), order,
    floor: (value) => (['white', 'yellow', 'red', 'navy'].includes(String(value)) ? value : ''),
    interim: day
  },
  role: { id, teamId: id, title: text(limits.text.title) },
  seat: { id, roleId: id, personId: id, main: Boolean, order },
  job: { id, teamId: id, title: text(limits.text.title), note: text(200), since: day, order },
  line: { id, from: id, to: id, kind: (value) => (value === 'dotted' ? 'dotted' : 'main'), note: text(200) },
  level: {
    id: (value) => (fieldKeys.includes(value as (typeof fieldKeys)[number]) ? value : ''),
    level: (value) => (['everyone', 'managers', 'admins'].includes(String(value)) ? value : 'admins')
  }
};

/** Keeps the known fields of a record, cleaned. `whole` fills in the rest. */
function cleanRecord(table: TableName, record: Loose, whole: boolean): Loose {
  if (table === 'person') {
    const out: Loose = {};
    // Older or hand-edited data can hold a field we'd refuse from a form. An
    // empty field is better than a lost person.
    const given: Loose = whole
      ? { kind: 'employee', job: '', ask: [], place: '', hours: '', start: '', languages: [], email: '', phone: '', birthday: '', leave: null, employeeId: '', photo: '', photoAlt: '', meet: [], ...record }
      : record;
    for (const [key, value] of Object.entries(given)) {
      if (key === 'id') continue;
      try {
        Object.assign(out, cleanPerson({ [key]: value } as Partial<Person>));
      } catch {
        if (key === 'name') throw new OrgError('name', 'Every person needs a name.');
        out[key] = '';
      }
    }
    if (whole) {
      out.id = id(record.id);
      if (!out.name) throw new OrgError('name', 'Every person needs a name.');
    }
    return out;
  }
  const known = fields[table] as Record<string, (value: unknown) => unknown>;
  const out: Loose = {};
  for (const [key, clean] of Object.entries(known))
    if (whole || key in record) out[key] = clean(record[key]);
  return out;
}

/** Rebuilds a chart that came from outside the server, field by field. */
export function cleanChart(input: unknown): Chart {
  const out = emptyChart('My company');
  const source = (input ?? {}) as Record<string, Record<string, Loose>>;
  if (Object.keys(source.person ?? {}).length > limits.people)
    throw new OrgError('limit', `A chart holds up to ${limits.people.toLocaleString('en-US')} people.`);
  for (const table of tableNames) {
    const rows = Object.values(source[table] ?? {});
    if (rows.length > limits.people * 4) throw new OrgError('limit', 'This chart is too big.');
    for (const row of rows) {
      const record = cleanRecord(table, row, true);
      if (record.id) (out[table] as Record<string, unknown>)[record.id as string] = record;
    }
  }
  out.company.company!.name ||= 'My company';
  const problem = checkChart(out);
  if (problem) throw new OrgError('rule', problem);
  return out;
}

export function cleanPatches(input: unknown): Patch[] {
  if (!Array.isArray(input)) return [];
  return (input as Patch[]).flatMap((patch) => {
    if (!patch || !tableNames.includes(patch.t) || !id(patch.id)) return [];
    const whole = patch.a === null || patch.b === null;
    const side = (values: Patch['a']) => (values ? cleanRecord(patch.t, values, whole) : null);
    try {
      return [{ t: patch.t, id: id(patch.id), a: side(patch.a), b: side(patch.b) }];
    } catch {
      return [];
    }
  });
}

export function cleanChanges(input: unknown): Change[] {
  if (!Array.isArray(input)) return [];
  let last = 0;
  return (input as Change[])
    .slice(-500)
    .filter((item) => item && !Number.isNaN(Date.parse(item.at)))
    .sort((a, b) => a.seq - b.seq)
    .map((item, i) => {
      // Times never run backward, or an earlier date would show nonsense.
      last = Math.max(last, Math.min(Date.parse(item.at), Date.now()));
      return {
        id: id(item.id) || `up-${i}`,
        seq: i + 1,
        at: new Date(last).toISOString(),
        by: cleanText(item.by, 80) || 'Someone',
        say: cleanText(item.say, 300),
        patches: cleanPatches(item.patches),
        undoes: id(item.undoes),
        undoneBy: id(item.undoneBy)
      };
    });
}

export function cleanMoves(input: unknown): SheetMove[] {
  if (!Array.isArray(input)) return [];
  if (input.length > 500) throw new OrgError('limit', 'A sheet holds up to 500 moves.');
  return (input as SheetMove[])
    .filter((move) => move && id(move.id) && move.op && canBeOnSheet(move.op))
    .map((move) => ({ id: id(move.id), op: move.op }));
}
