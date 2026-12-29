import { applyPatches, checkChart, invert, same } from './draft';
import { indexOf } from './query';
import {
  type Change,
  type Chart,
  OrgError,
  type Patch,
  type TableName
} from './types';

/** The chart as it was at the end of a moment: later changes, taken back. */
export function chartAt(chart: Chart, changes: Change[], at: string): Chart {
  const time = Date.parse(at);
  const later = changes
    .filter((change) => Date.parse(change.at) > time)
    .sort((a, b) => b.seq - a.seq);
  let out = chart;
  for (const change of later) out = applyPatches(out, invert(change.patches));
  return out;
}

/** The last moment of a day where the viewer is. */
export const endOfDay = (day: string): string =>
  new Date(`${day}T23:59:59.999`).toISOString();

const label: Record<TableName, string> = {
  company: 'The company',
  person: 'This person',
  team: 'This team',
  role: 'This role',
  seat: 'This role',
  job: 'This open job',
  line: 'This reporting line',
  level: 'This field'
};

/** Patches that take back 1 change. Stops, with the reason, if somebody has
 * since changed the same thing. */
export function undoPatches(chart: Chart, change: Change): Patch[] {
  if (change.undoneBy)
    throw new OrgError('undone', 'This change has already been undone.');
  const patches = invert(change.patches);
  for (const patch of patches) {
    const now = chart[patch.t][patch.id] as Record<string, unknown> | undefined;
    const name = String(now?.name ?? now?.title ?? '') || label[patch.t];
    if (patch.b === null) {
      if (now)
        throw new OrgError('conflict', `${name} is already back in the chart.`);
      continue;
    }
    if (!now)
      throw new OrgError(
        'conflict',
        `${label[patch.t]} is no longer in the chart, so this can’t be undone.`
      );
    for (const key of Object.keys(patch.b))
      if (!same(now[key], patch.b[key]))
        throw new OrgError(
          'conflict',
          `${name} has changed again since then. Undo the later change first.`
        );
  }
  const after = applyPatches(chart, patches);
  const problem = checkChart(after);
  if (problem)
    throw new OrgError('conflict', `This can’t be undone on its own. ${problem}`);
  return patches;
}

export type Fact = { what: string; from: string; to: string };

/** A change as before-and-after lines a person can read. */
export function factsOf(change: Change, chart: Chart): Fact[] {
  const { nameOf } = indexOf(chart);
  // Records that are gone now still have their names in the change.
  const names = new Map<string, string>();
  for (const patch of change.patches) {
    const record = patch.a ?? patch.b;
    const name = record?.name ?? record?.title;
    if (typeof name === 'string') names.set(patch.id, name);
  }
  const who = (id: unknown) =>
    nameOf(String(id)) ||
    chart.team[String(id)]?.name ||
    names.get(String(id)) ||
    (id ? 'someone who has left the chart' : 'nobody');
  const show = (key: string, value: unknown): string => {
    if (value === null || value === undefined || value === '') return 'empty';
    if (['leadId', 'parentId', 'to', 'from', 'teamId', 'personId'].includes(key))
      return who(value);
    if (key === 'photo') return 'a portrait';
    if (key === 'roleId')
      return chart.role[String(value)]?.title ?? names.get(String(value)) ?? 'a role';
    if (Array.isArray(value))
      return (
        value
          .map((item) =>
            typeof item === 'object' && item
              ? 'id' in item
                ? who((item as { id: string }).id)
                : String((item as { name?: string }).name ?? '')
              : String(item)
          )
          .join(', ') || 'empty'
      );
    if (typeof value === 'object') {
      const leave = value as { until?: string };
      return leave.until ? `on leave until ${leave.until}` : 'on leave';
    }
    return String(value);
  };
  const keyNames: Record<string, string> = {
    leadId: 'lead',
    parentId: 'part of',
    roleId: 'role',
    ask: 'ask me about',
    job: 'job in their own words',
    employeeId: 'employee ID',
    level: 'audience',
    start: 'start date',
    phone: 'mobile number',
    interim: 'filling in'
  };
  const out: Fact[] = [];
  const bosses = new Map<string, { from: string; to: string }>();
  for (const patch of change.patches) {
    const record = (patch.a ?? patch.b)!;
    if (patch.t === 'line') {
      const full = { ...(chart.line[patch.id] ?? {}), ...record } as Record<string, unknown>;
      const from = String(full.from ?? '');
      if (full.kind === 'dotted')
        out.push({
          what: `${who(from)}, dotted line`,
          from: patch.b ? who(patch.b.to ?? full.to) : 'none',
          to: patch.a ? who(patch.a.to ?? full.to) : 'none'
        });
      else {
        const entry = bosses.get(from) ?? { from: 'nobody', to: 'nobody' };
        if (patch.b?.to) entry.from = who(patch.b.to);
        if (patch.a?.to) entry.to = who(patch.a.to);
        bosses.set(from, entry);
      }
      continue;
    }
    if (patch.t === 'role') continue;
    if (patch.t === 'seat') {
      const person = who(record.personId ?? chart.seat[patch.id]?.personId);
      const roleName = (id: unknown) => {
        const role = chart.role[String(id)];
        const team = role && chart.team[role.teamId]?.name;
        return show('roleId', id) + (team ? `, ${team}` : '');
      };
      out.push({
        what: `${person}, role`,
        from: patch.b?.roleId ? roleName(patch.b.roleId) : 'none',
        to: patch.a?.roleId ? roleName(patch.a.roleId) : 'none'
      });
      continue;
    }
    const subject =
      patch.t === 'company' ? 'Company' : patch.t === 'level' ? patch.id : who(patch.id);
    if (patch.b === null)
      out.push({ what: subject, from: 'not in the chart', to: 'added' });
    else if (patch.a === null)
      out.push({ what: subject, from: 'in the chart', to: 'removed' });
    else
      for (const key of Object.keys(patch.a)) {
        if (key === 'order' || key === 'photoAlt') continue;
        out.push({
          what: `${subject}, ${keyNames[key] ?? key}`,
          from: show(key, patch.b[key]),
          to: show(key, patch.a[key])
        });
      }
  }
  for (const [id, entry] of bosses)
    out.push({ what: `${who(id)}, boss`, ...entry });
  return out;
}
