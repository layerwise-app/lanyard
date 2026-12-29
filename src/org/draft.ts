import { findCircle, indexOf } from './query';
import {
  type Chart,
  OrgError,
  type Patch,
  type TableName,
  type Tables,
  tableNames
} from './types';

export const same = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A working copy that remembers which records it touched. The chart it was
 * made from never changes. */
export class Draft {
  readonly before: Chart;
  chart: Chart;
  private touched = new Map<string, [TableName, string]>();
  private owned = new Set<TableName>();

  constructor(chart: Chart) {
    this.before = chart;
    this.chart = { ...chart };
  }

  get<T extends TableName>(table: T, id: string): Tables[T] | undefined {
    return this.chart[table][id] as Tables[T] | undefined;
  }

  need<T extends TableName>(table: T, id: string, what = 'record'): Tables[T] {
    const found = this.get(table, id);
    if (!found)
      throw new OrgError('gone', `This ${what} is no longer in the chart.`);
    return found;
  }

  private own(table: TableName, id: string) {
    if (!this.owned.has(table)) {
      this.owned.add(table);
      this.chart = { ...this.chart, [table]: { ...this.chart[table] } };
    } else {
      // A new object each time, so cached lookups never go stale.
      this.chart = { ...this.chart };
    }
    this.touched.set(`${table}:${id}`, [table, id]);
  }

  put<T extends TableName>(table: T, record: Tables[T]) {
    this.own(table, record.id);
    (this.chart[table] as Record<string, Tables[T]>)[record.id] = record;
  }

  set<T extends TableName>(table: T, id: string, values: Partial<Tables[T]>) {
    this.put(table, { ...this.need(table, id), ...values });
  }

  del(table: TableName, id: string) {
    if (!this.chart[table][id]) return;
    this.own(table, id);
    delete this.chart[table][id];
  }

  get index() {
    return indexOf(this.chart);
  }

  /** What changed, with only the fields that differ. */
  patches(): Patch[] {
    const out: Patch[] = [];
    for (const [table, id] of this.touched.values()) {
      const b = this.before[table][id] as Record<string, unknown> | undefined;
      const a = this.chart[table][id] as Record<string, unknown> | undefined;
      if (!a && !b) continue;
      if (!a || !b) {
        out.push({ t: table, id, b: b ?? null, a: a ?? null });
        continue;
      }
      const from: Record<string, unknown> = {};
      const to: Record<string, unknown> = {};
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (same(a[key], b[key])) continue;
        from[key] = b[key] ?? null;
        to[key] = a[key] ?? null;
      }
      if (Object.keys(to).length) out.push({ t: table, id, b: from, a: to });
    }
    return out;
  }
}

/** Applies patches forward. Unknown records are skipped. */
export function applyPatches(chart: Chart, patches: Patch[]): Chart {
  const next = { ...chart };
  const owned = new Set<TableName>();
  for (const patch of patches) {
    if (!tableNames.includes(patch.t)) continue;
    if (!owned.has(patch.t)) {
      owned.add(patch.t);
      (next as Record<string, unknown>)[patch.t] = { ...next[patch.t] };
    }
    const table = next[patch.t] as Record<string, unknown>;
    if (patch.a === null) delete table[patch.id];
    else if (patch.b === null) table[patch.id] = patch.a;
    else if (table[patch.id])
      table[patch.id] = { ...(table[patch.id] as object), ...patch.a };
  }
  return next;
}

export const invert = (patches: Patch[]): Patch[] =>
  patches.map((patch) => ({ ...patch, a: patch.b, b: patch.a })).reverse();

export const circleMessage = (chart: Chart, ids: string[]): string => {
  const { nameOf } = indexOf(chart);
  if (ids.length === 1)
    return `${nameOf(ids[0]!)} can’t be their own boss.`;
  const names = [...ids, ids[0]!].map(nameOf);
  return `This would make a circle: ${names.join(' → ')}. Nobody can be their own boss.`;
};

/** Every rule a chart must keep. Returns the first problem in words. */
export function checkChart(chart: Chart): string | null {
  const node = (id: string) => Boolean(chart.person[id] ?? chart.job[id]);
  const mains = new Set<string>();
  for (const line of Object.values(chart.line)) {
    if (!node(line.from) || !node(line.to))
      return 'A reporting line points to someone who isn’t in the chart.';
    if (line.kind === 'main') {
      if (mains.has(line.from)) return 'Somebody has 2 main bosses.';
      mains.add(line.from);
    }
  }
  const circle = findCircle(Object.values(chart.line));
  if (circle) return circleMessage(chart, circle);
  const mainSeats = new Map<string, number>();
  for (const seat of Object.values(chart.seat)) {
    if (!chart.role[seat.roleId] || !chart.person[seat.personId])
      return 'A role points to someone who isn’t in the chart.';
    if (seat.main)
      mainSeats.set(seat.personId, (mainSeats.get(seat.personId) ?? 0) + 1);
  }
  for (const id of Object.keys(chart.person))
    if (mainSeats.get(id) !== 1)
      return `${chart.person[id]!.name} needs exactly 1 main role.`;
  for (const role of Object.values(chart.role))
    if (!chart.team[role.teamId]) return 'A role is in a team that is gone.';
  for (const job of Object.values(chart.job))
    if (!chart.team[job.teamId]) return 'An open job is in a team that is gone.';
  for (const team of Object.values(chart.team)) {
    if (team.parentId && !chart.team[team.parentId])
      return `${team.name} sits in a team that is gone.`;
    if (team.leadId && !node(team.leadId))
      return `${team.name} is led by someone who isn’t in the chart.`;
    const seen = new Set([team.id]);
    for (let at = team.parentId; at; at = chart.team[at]?.parentId ?? '') {
      if (seen.has(at)) return `${team.name} can’t be inside itself.`;
      seen.add(at);
    }
  }
  return null;
}
