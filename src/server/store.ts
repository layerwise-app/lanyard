import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/d1';
import { type SQLiteColumn, type SQLiteTable, getTableConfig } from 'drizzle-orm/sqlite-core';
import * as t from '~/db/schema';
import { applyPatches } from '~/org/draft';
import {
  type Change,
  type Chart,
  OrgError,
  type Patch,
  type TableName,
  emptyChart,
  newId
} from '~/org/types';

export type Db = ReturnType<typeof drizzle>;

/** Chart records and the tables that hold them. */
const tables = {
  person: t.person,
  team: t.team,
  role: t.role,
  seat: t.seat,
  job: t.openJob,
  line: t.reportingLine,
  level: t.fieldLevel
} as const;

type Column = SQLiteColumn & { name: string };

const columnsOf = (table: SQLiteTable): [string, Column][] =>
  Object.entries(table as unknown as Record<string, Column>).filter(
    ([key, column]) => key !== 'companyId' && column && typeof column === 'object' && 'name' in column && getTableConfig(table).columns.includes(column as never)
  );

/** Loads a whole chart in 8 small queries. */
export async function loadChart(db: Db, companyId: string): Promise<{ chart: Chart; seq: number }> {
  const names = Object.keys(tables) as (keyof typeof tables)[];
  const [companies, ...lists] = await Promise.all([
    db.select().from(t.company).where(eq(t.company.id, companyId)),
    ...names.map((name) => {
      const table = tables[name];
      return db.select().from(table as typeof t.person).where(eq(table.companyId, companyId));
    })
  ]);
  const row = companies[0];
  if (!row) throw new OrgError('gone', 'This company is no longer here.');
  const chart = emptyChart(row.name);
  chart.company.company!.places = row.places;
  names.forEach((name, i) => {
    const target = chart[name] as Record<string, unknown>;
    for (const { companyId: _, ...record } of lists[i] as (Record<string, unknown> & { id: string })[])
      target[record.id] = record;
  });
  return { chart, seq: row.seq };
}

const chunk = <V>(items: V[], size: number): V[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** 1 statement per table, however many records: the rows travel as JSON. */
export function writeRecords(db: Db, companyId: string, chart: Chart, patches: Patch[]) {
  const out = [];
  const touched = new Map<TableName, Set<string>>();
  for (const patch of patches) {
    if (!touched.has(patch.t)) touched.set(patch.t, new Set());
    touched.get(patch.t)!.add(patch.id);
  }
  const upserts = [];
  for (const [name, ids] of touched) {
    if (name === 'company') {
      const { name: title, places } = chart.company.company!;
      out.push(db.update(t.company).set({ name: title, places }).where(eq(t.company.id, companyId)));
      continue;
    }
    const table = tables[name];
    const gone = [...ids].filter((id) => !chart[name][id]);
    const kept = [...ids].map((id) => chart[name][id]).filter(Boolean);
    for (const part of chunk(gone, 5000))
      out.push(
        db.run(sql`delete from ${table} where ${table.companyId} = ${companyId} and ${table.id} in (select value from json_each(${JSON.stringify(part)}))`)
      );
    const columns = columnsOf(table);
    const names = sql.raw(['company_id', ...columns.map(([, column]) => column.name)].map((c) => `"${c}"`).join(', '));
    const values = sql.raw(columns.map(([key]) => `json_extract(value, '$.${key}')`).join(', '));
    for (const part of chunk(kept, 400))
      upserts.push(
        db.run(sql`insert or replace into ${table} (${names}) select ${companyId}, ${values} from json_each(${JSON.stringify(part)})`)
      );
  }
  // Deletes come first, so a new main boss never meets the old one.
  return [...out, ...upserts];
}

/** Any number of rows in 1 statement per 400. For tables without timestamps. */
export function insertMany(db: Db, table: SQLiteTable, rows: Record<string, unknown>[]) {
  const columns = Object.entries(table as unknown as Record<string, Column>).filter(([, column]) => getTableConfig(table).columns.includes(column as never));
  const names = sql.raw(columns.map(([, column]) => `"${column.name}"`).join(', '));
  const values = sql.raw(columns.map(([key]) => `json_extract(value, '$.${key}')`).join(', '));
  return chunk(rows, 400).map((part) => db.run(sql`insert into ${table} (${names}) select ${values} from json_each(${JSON.stringify(part)})`));
}

export type NewChange = Pick<Change, 'say' | 'patches'> & {
  byId: string;
  by: string;
  at?: string;
  id?: string;
  undoes?: string;
};

/** Statements that record a change under the next number. If somebody else
 * took that number first, the whole batch fails and nothing is written. */
export function writeChange(db: Db, companyId: string, seq: number, change: NewChange, now: Date) {
  const id = change.id ?? newId('c');
  const parts = chunk(change.patches, 250);
  return {
    id,
    statements: [
      ...(parts.length ? parts : [[]]).map((patches, part) =>
        db.insert(t.change).values({
          companyId,
          seq,
          part,
          id,
          at: change.at ?? now.toISOString(),
          byId: change.byId,
          by: change.by,
          say: change.say,
          patches,
          undoes: change.undoes ?? ''
        })
      ),
      db.update(t.company).set({ seq }).where(eq(t.company.id, companyId))
    ]
  };
}

export async function runBatch(db: Db, statements: unknown[]) {
  if (statements.length) await db.batch(statements as unknown as Parameters<Db['batch']>[0]);
}

export const isTaken = (error: unknown): boolean => {
  for (let at = error; at instanceof Error; at = at.cause)
    if (/UNIQUE constraint failed/i.test(at.message)) return true;
  return false;
};

function join(rows: (typeof t.change.$inferSelect)[]): (Change & { byId: string })[] {
  const out = new Map<number, Change & { byId: string }>();
  for (const row of [...rows].sort((a, b) => a.seq - b.seq || a.part - b.part)) {
    const known = out.get(row.seq);
    if (known) known.patches.push(...row.patches);
    else
      out.set(row.seq, {
        id: row.id,
        seq: row.seq,
        at: row.at,
        by: row.by,
        byId: row.byId,
        say: row.say,
        patches: [...row.patches],
        ...(row.undoes && { undoes: row.undoes }),
        ...(row.undoneBy && { undoneBy: row.undoneBy })
      });
  }
  return [...out.values()];
}

/** The latest changes, newest first. */
export async function loadChanges(db: Db, companyId: string, limit: number) {
  const rows = await db
    .select()
    .from(t.change)
    .where(eq(t.change.companyId, companyId))
    .orderBy(desc(t.change.seq))
    .limit(limit);
  return join(rows).reverse();
}

export async function loadChange(db: Db, companyId: string, id: string) {
  const rows = await db
    .select()
    .from(t.change)
    .where(and(eq(t.change.companyId, companyId), eq(t.change.id, id)));
  return join(rows)[0];
}

export async function loadChangesAfter(db: Db, companyId: string, at: string) {
  const rows = await db
    .select()
    .from(t.change)
    .where(and(eq(t.change.companyId, companyId), gt(t.change.at, at)));
  return join(rows);
}

