import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/d1';
import type { SendEmailInput } from '~/lib/email';
import type { Ctx, Me } from '~/server/service';
import type { Db } from '~/server/store';
import { user } from '~/db/schema';

/** The real migrations on an in-memory SQLite, behind the D1 calls Drizzle
 * makes. */
export function testDb(): Db & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  for (const folder of readdirSync('drizzle').sort())
    for (const statement of readFileSync(`drizzle/${folder}/migration.sql`, 'utf8').split('--> statement-breakpoint'))
      if (statement.trim()) raw.exec(statement);
  const fix = (values: unknown[]) => values.map((v) => (typeof v === 'boolean' ? Number(v) : v)) as SQLInputValue[];
  const prepare = (query: string, values: unknown[] = []) => {
    const statement = {
      bind: (...next: unknown[]) => prepare(query, next),
      all: async () => ({ success: true, meta: {}, results: raw.prepare(query).all(...fix(values)) }),
      run: async () => ({ success: true, meta: raw.prepare(query).run(...fix(values)), results: [] }),
      first: async () => raw.prepare(query).get(...fix(values)) ?? null,
      raw: async () => {
        const prepared = raw.prepare(query);
        prepared.setReturnArrays(true);
        return prepared.all(...fix(values));
      },
      now: () => {
        const prepared = raw.prepare(query);
        return /^\s*(select|with)|returning/i.test(query)
          ? { success: true, meta: {}, results: prepared.all(...fix(values)) }
          : { success: true, meta: prepared.run(...fix(values)), results: [] };
      }
    };
    return statement;
  };
  const d1 = {
    prepare,
    // Like D1: all statements in 1 transaction, with nothing in between.
    batch: async (statements: { now: () => unknown }[]) => {
      raw.exec('BEGIN');
      try {
        const out = statements.map((statement) => statement.now());
        raw.exec('COMMIT');
        return out;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    }
  };
  return Object.assign(drizzle(d1 as never) as Db, { raw });
}

export function world(start = '2026-12-29T18:00:00Z') {
  const db = testDb();
  const mails: SendEmailInput[] = [];
  const files = new Map<string, Uint8Array>();
  const codes: { email: string; type: string }[] = [];
  const state = { now: new Date(start), mailFails: false };
  const users = new Map<string, Me>();
  const add = async (name: string, emailVerified = true): Promise<Me> => {
    const me: Me = { id: `user-${name}`, name, email: `${name.toLowerCase()}@example.com`, emailVerified };
    await db.insert(user).values({ ...me, createdAt: state.now, updatedAt: state.now });
    users.set(name, me);
    return me;
  };
  const as = (name: string | null): Ctx => ({
    db,
    user: name ? users.get(name)! : null,
    email: {
      send: async (input) => {
        if (state.mailFails) return { data: null, error: { code: 'send_failed', message: 'no' } };
        mails.push(input);
        return { data: { id: String(mails.length) }, error: null };
      }
    },
    storage: {
      put: async (key, body) => {
        files.set(key, new Uint8Array(body as ArrayBuffer));
        return {} as never;
      },
      get: async (key) => (files.has(key) ? ({ key, contentType: 'image/webp' } as never) : null),
      delete: async (keys) => {
        for (const key of [keys].flat()) files.delete(key);
      }
    },
    sendCode: async (email, type) => {
      if (state.mailFails) throw new Error('no');
      codes.push({ email, type });
    },
    origin: 'https://lanyard.test',
    now: state.now
  });
  return { db, mails, codes, files, state, add, as, users };
}
