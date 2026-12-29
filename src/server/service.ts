import { and, asc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import * as t from '~/db/schema';
import { config } from '~/lanyard.config';
import type { ProjectEmailRpc } from '~/lib/email';
import type { ProjectStorageRpc } from '~/lib/storage';
import { cleanChanges, cleanChart, cleanMoves, cleanPatches } from '~/org/clean';
import { isDay, safeZone, sayDay, today } from '~/org/dates';
import { applyPatches } from '~/org/draft';
import { chartAt, undoPatches } from '~/org/history';
import type { ImportInput } from '~/org/import/plan';
import { planImport } from '~/org/import/plan';
import { type Op, applyOps } from '~/org/ops';
import { indexOf } from '~/org/query';
import { type Sheet, type SheetStatus, sheetOps } from '~/org/sheet';
import { cleanText, plural } from '~/org/text';
import {
  type Change,
  type Chart,
  type MemberRole,
  OrgError,
  type Patch,
  type Viewer,
  companyOf
} from '~/org/types';
import { hiddenFields, mayDo, outsideChart, redact, redactChange } from '~/org/visibility';
import { type Sent, emailsLeft, invitationMail, sendMail, sheetMail } from './emails';
import { stripMetadata } from './files';
import { type Db, insertMany, isTaken, loadChange, loadChanges, loadChangesAfter, loadChart, runBatch, writeChange, writeRecords } from './store';

export type Me = { id: string; name: string; email: string; emailVerified: boolean };

/** Everything an action needs from outside. Tests pass their own. */
export type Ctx = {
  db: Db;
  user: Me | null;
  email: Pick<ProjectEmailRpc, 'send'>;
  storage: Pick<ProjectStorageRpc, 'put' | 'get' | 'delete'>;
  /** Makes a one-time code and emails it. Throws when no email went out. */
  sendCode: (email: string, type: 'email-verification' | 'forget-password') => Promise<void>;
  origin: string;
  now: Date;
};

type In<T> = { companyId: string } & T;

const iso = (date: Date) => date.toISOString();
const uuid = () => crypto.randomUUID();
const roles: MemberRole[] = ['admin', 'manager', 'member'];
const rank: Record<MemberRole, number> = { member: 0, manager: 1, admin: 2 };

async function hash(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** 128 random bits, as 32 hexadecimal letters. */
export const newToken = (): string =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

function signedIn(ctx: Ctx): Me {
  if (!ctx.user) throw new OrgError('signed-out', 'Sign in to do this.');
  return ctx.user;
}

/** The 1 door into a company. Every action below goes through it, so a removed
 * member and a stranger get the same answer. */
async function enter(ctx: Ctx, companyId: unknown, least: MemberRole = 'member') {
  const user = signedIn(ctx);
  const [row] = await ctx.db
    .select()
    .from(t.member)
    .where(and(eq(t.member.companyId, String(companyId)), eq(t.member.userId, user.id)));
  if (!row) throw new OrgError('no-access', 'This company isn’t here, or you don’t belong to it.');
  if (rank[row.role] < rank[least])
    throw new OrgError('role', least === 'admin' ? 'Only an admin can do this.' : 'Only managers and admins can do this.');
  const viewer: Viewer = { role: row.role, personId: row.personId };
  return { user, member: row, viewer };
}

type Prepared = { patches: Patch[]; say: string; undoes?: string; extra?: (changeId: string) => unknown[]; at?: string };

/** Loads the chart, works out a change, and saves both in 1 step. When
 * somebody else saved first, it starts again from what they saved. */
async function save(ctx: Ctx, companyId: string, by: { id: string; name: string }, make: (chart: Chart) => Prepared | Promise<Prepared>) {
  for (let tries = 0; ; tries++) {
    const { chart, seq } = await loadChart(ctx.db, companyId);
    const made = await make(chart);
    if (!made.patches.length && !made.extra) return { chart, seq, change: null };
    const after = applyPatches(chart, made.patches);
    // Changes in quick succession still get rising times.
    const change = writeChange(ctx.db, companyId, seq + 1, { ...made, byId: by.id, by: by.name }, ctx.now);
    try {
      await runBatch(ctx.db, [
        ...change.statements,
        ...writeRecords(ctx.db, companyId, after, made.patches),
        ...(made.extra?.(change.id) ?? [])
      ]);
    } catch (error) {
      if (tries < 4 && isTaken(error)) continue;
      throw error;
    }
    return {
      chart: after,
      seq: seq + 1,
      change: { id: change.id, seq: seq + 1, at: made.at ?? iso(ctx.now), by: by.name, say: made.say, patches: made.patches, ...(made.undoes && { undoes: made.undoes }) } satisfies Change
    };
  }
}

const zoneOf = (chart: Chart) => safeZone(companyOf(chart).places[0]?.tz);

/** Midnight at the start of a day in a time zone. */
export function startOfDay(day: string, zone: string): Date {
  const guess = Date.parse(`${day}T00:00:00Z`);
  const shown = new Intl.DateTimeFormat('en-US', { timeZone: safeZone(zone), hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(guess));
  const part = (type: string) => Number(shown.find((item) => item.type === type)?.value);
  const local = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'));
  return new Date(guess - (local - guess));
}

/** Makes planned sheets real once their day has come. Nothing runs on a timer:
 * whoever opens the chart first sets it off, and the change is dated to the
 * morning it was planned for. */
async function makeDueSheetsReal(ctx: Ctx, companyId: string) {
  const due = await ctx.db
    .select()
    .from(t.sheet)
    .where(and(eq(t.sheet.companyId, companyId), eq(t.sheet.status, 'scheduled'), sql`${t.sheet.realOn} <= ${iso(new Date(ctx.now.getTime() + 864e5)).slice(0, 10)}`))
    .orderBy(asc(t.sheet.realOn));
  for (const row of due) {
    const moves = await movesOf(ctx.db, row.id);
    try {
      await save(ctx, companyId, { id: row.byId, name: row.plannedBy || row.by }, async (chart) => {
        if (row.realOn > today(zoneOf(chart), ctx.now)) throw new OrgError('early', '');
        const [still] = await ctx.db.select({ status: t.sheet.status }).from(t.sheet).where(eq(t.sheet.id, row.id));
        if (still?.status !== 'scheduled') throw new OrgError('early', '');
        const { patches } = applyOps(chart, sheetOps(chart, moves));
        const [last] = await loadChanges(ctx.db, companyId, 1);
        const at = Math.max(startOfDay(row.realOn, zoneOf(chart)).getTime(), last ? Date.parse(last.at) : 0);
        return {
          patches,
          at: iso(new Date(at)),
          say: `Made the sheet “${row.name}” real, as planned for ${sayDay(row.realOn)}`,
          extra: () => [ctx.db.update(t.sheet).set({ status: 'real' }).where(eq(t.sheet.id, row.id))]
        };
      });
    } catch (error) {
      if (!(error instanceof OrgError)) throw error;
      if (error.code === 'early') continue;
      // Better late than half done: the sheet waits for a person.
      await ctx.db
        .update(t.sheet)
        .set({ status: 'open', held: `This sheet was planned for ${sayDay(row.realOn)}, but the chart has changed since. ${error.message}` })
        .where(and(eq(t.sheet.id, row.id), eq(t.sheet.status, 'scheduled')));
    }
  }
}

async function movesOf(db: Db, sheetId: string) {
  const rows = await db.select().from(t.sheetChange).where(eq(t.sheetChange.sheetId, sheetId)).orderBy(asc(t.sheetChange.order));
  return rows.map((row) => ({ id: row.id, op: row.op }));
}

/** A sheet for someone who made it or got it shared. Others can't tell that it
 * exists, not even admins. */
async function openSheet(ctx: Ctx, companyId: string, sheetId: string, memberId: string, userId: string) {
  const [row] = await ctx.db
    .select()
    .from(t.sheet)
    .where(and(eq(t.sheet.id, String(sheetId)), eq(t.sheet.companyId, companyId)));
  const shares = row ? await ctx.db.select().from(t.sheetShare).where(eq(t.sheetShare.sheetId, row.id)) : [];
  if (!row || (row.byId !== userId && !shares.some((share) => share.memberId === memberId)))
    throw new OrgError('no-access', 'This sheet isn’t here, or it isn’t shared with you.');
  return { row, shares };
}

async function names(db: Db, companyId: string) {
  return db
    .select({ id: t.member.id, name: t.user.name, email: t.user.email, role: t.member.role, personId: t.member.personId, userId: t.user.id })
    .from(t.member)
    .innerJoin(t.user, eq(t.member.userId, t.user.id))
    .where(eq(t.member.companyId, companyId))
    .orderBy(asc(t.member.createdAt));
}

async function toSheet(ctx: Ctx, row: typeof t.sheet.$inferSelect): Promise<Sheet> {
  const shared = await ctx.db
    .select({ id: t.member.id, name: t.user.name })
    .from(t.sheetShare)
    .innerJoin(t.member, eq(t.sheetShare.memberId, t.member.id))
    .innerJoin(t.user, eq(t.member.userId, t.user.id))
    .where(eq(t.sheetShare.sheetId, row.id));
  return {
    id: row.id, name: row.name, note: row.note, by: row.by, byId: row.byId, at: iso(row.createdAt),
    status: row.status, realOn: row.realOn, held: row.held, moves: await movesOf(ctx.db, row.id), shared
  };
}

const photoKey = (companyId: string, photo: string) => `companies/${companyId}/${photo}`;

/** Online, a portrait is a file of the same person or 1 from the sample. */
function checkPhotos(ops: Op[]) {
  for (const op of ops) {
    const photo = op.op === 'editPerson' ? op.set?.photo : op.op === 'addPerson' ? op.person?.photo : undefined;
    if (!photo || photo.startsWith('portraits/')) continue;
    if (!('id' in op) || !photo.startsWith(`photos/${op.id}/`))
      throw new OrgError('photo', 'Upload the portrait from the person’s own page.');
  }
}

async function lastAdmin(db: Db, companyId: string, memberId: string) {
  const others = await db
    .select({ id: t.member.id })
    .from(t.member)
    .where(and(eq(t.member.companyId, companyId), eq(t.member.role, 'admin'), ne(t.member.id, memberId)))
    .limit(1);
  if (!others.length) throw new OrgError('last-admin', 'A company needs at least 1 admin. Make somebody else an admin first.');
}

async function linkFor(db: Db, token: unknown) {
  const text = String(token ?? '');
  if (!/^[0-9a-f]{32}$/.test(text)) return undefined;
  const [row] = await db.select().from(t.link).where(and(eq(t.link.token, text), eq(t.link.on, true)));
  return row;
}

const emailLimit = `Today’s ${config.limits.emailsPerDay} emails are used up. Try again tomorrow.`;

export const service = {
  // Codes by email

  async sendConfirmation(ctx: Ctx, _input: Record<string, never>): Promise<Sent> {
    const user = signedIn(ctx);
    if (user.emailVerified) return { sent: true, why: '' };
    if (!(await emailsLeft(ctx.db, ctx.now))) return { sent: false, why: emailLimit };
    try {
      await ctx.sendCode(user.email, 'email-verification');
      return { sent: true, why: '' };
    } catch (error) {
      console.warn('[email]', error instanceof Error ? error.message : error);
      return { sent: false, why: 'The email couldn’t be sent. Try again in a few minutes.' };
    }
  },

  /** Says the same for every address, so nobody learns who has an account. */
  async sendReset(ctx: Ctx, { email }: { email: string }): Promise<Sent> {
    if (!(await emailsLeft(ctx.db, ctx.now))) return { sent: false, why: emailLimit };
    const address = cleanText(email, 254).toLowerCase();
    const [user] = await ctx.db.select({ email: t.user.email }).from(t.user).where(eq(t.user.email, address));
    if (user) await ctx.sendCode(user.email, 'forget-password').catch((error: unknown) => console.warn('[email]', error instanceof Error ? error.message : error));
    return { sent: true, why: '' };
  },

  // Companies

  async listCompanies(ctx: Ctx, _input: Record<string, never>) {
    const user = signedIn(ctx);
    return ctx.db
      .select({
        id: t.company.id,
        name: t.company.name,
        role: t.member.role,
        people: sql<number>`(select count(*) from ${t.person} where ${t.person.companyId} = ${t.company.id})`
      })
      .from(t.member)
      .innerJoin(t.company, eq(t.member.companyId, t.company.id))
      .where(eq(t.member.userId, user.id))
      .orderBy(asc(t.company.createdAt));
  },

  /** Saves a chart from the browser online. Safe to repeat with 1 key. */
  async createCompany(ctx: Ctx, input: { key: string; chart: unknown; changes?: unknown; sheets?: { name: string; note?: string; moves: unknown }[] }) {
    const user = signedIn(ctx);
    const key = `${user.id}:${cleanText(input.key, 60) || uuid()}`;
    const again = async () => {
      const [row] = await ctx.db.select({ id: t.company.id }).from(t.company).where(eq(t.company.uploadKey, key));
      return row;
    };
    const known = await again();
    if (known) return { companyId: known.id };
    const mine = await ctx.db.select({ id: t.member.id }).from(t.member).where(eq(t.member.userId, user.id));
    if (mine.length >= 20) throw new OrgError('limit', 'An account can belong to up to 20 companies.');
    const chart = cleanChart(input.chart);
    const withoutLocal = (value: string) => (/^(data:|photos\/)/.test(value) ? '' : value);
    // Pictures are uploaded 1 by 1 afterward.
    for (const [id, person] of Object.entries(chart.person))
      if (withoutLocal(person.photo) !== person.photo) chart.person[id] = { ...person, photo: '' };
    for (const field of Object.keys(config.levels) as (keyof typeof config.levels)[])
      chart.level[field] ??= { id: field, level: config.levels[field] };
    const changes = cleanChanges(input.changes).map((change) => ({
      ...change,
      patches: change.patches.map((patch) => {
        const side = (values: Patch['a']) =>
          values && typeof values.photo === 'string' ? { ...values, photo: withoutLocal(values.photo) } : values;
        return { ...patch, a: side(patch.a), b: side(patch.b) };
      })
    }));
    const id = uuid();
    const all: Patch[] = [];
    for (const table of ['person', 'team', 'role', 'seat', 'job', 'line', 'level'] as const)
      for (const record of Object.values(chart[table])) all.push({ t: table, id: record.id, b: null, a: {} });
    const { name, places } = companyOf(chart);
    const statements: unknown[] = [
      ctx.db.insert(t.company).values({ id, name, places, seq: 0, uploadKey: key, createdAt: ctx.now }),
      ctx.db.insert(t.member).values({ id: uuid(), companyId: id, userId: user.id, role: 'admin', personId: Object.values(chart.person).find((p) => p.email && p.email === user.email.toLowerCase() && user.emailVerified)?.id ?? '', createdAt: ctx.now }),
      ...writeRecords(ctx.db, id, chart, all)
    ];
    // Older changes come along, so undo and earlier dates keep working.
    statements.push(
      ...insertMany(ctx.db, t.change, changes.map((change) => ({ ...change, companyId: id, part: 0, byId: '' })))
    );
    const seq = changes.length + 1;
    statements.push(...writeChange(ctx.db, id, seq, { say: `Saved ${name} online`, patches: [], byId: user.id, by: user.name }, ctx.now).statements);
    for (const sheet of (input.sheets ?? []).slice(0, 20)) {
      const sheetId = uuid();
      statements.push(
        ctx.db.insert(t.sheet).values({ id: sheetId, companyId: id, name: cleanText(sheet.name, 80) || 'Sheet', note: cleanText(sheet.note, 400), byId: user.id, by: user.name, status: 'open', createdAt: ctx.now }),
        ...insertMany(ctx.db, t.sheetChange, cleanMoves(sheet.moves).map((move, order) => ({ sheetId, id: move.id, order, op: move.op })))
      );
    }
    try {
      await runBatch(ctx.db, statements);
    } catch (error) {
      const other = isTaken(error) ? await again() : undefined;
      if (other) return { companyId: other.id };
      throw error;
    }
    return { companyId: id };
  },

  async getCompany(ctx: Ctx, { companyId }: In<object>) {
    const { viewer, member } = await enter(ctx, companyId);
    await makeDueSheetsReal(ctx, companyId);
    const { chart, seq } = await loadChart(ctx.db, companyId);
    return {
      seq,
      chart: redact(chart, viewer),
      me: { memberId: member.id, userId: member.userId, role: member.role, personId: member.personId, team: viewer.role === 'manager' && viewer.personId ? [...indexOf(chart).below(viewer.personId)] : [] }
    };
  },

  async deleteCompany(ctx: Ctx, { companyId, name }: In<{ name: string }>) {
    await enter(ctx, companyId, 'admin');
    const { chart } = await loadChart(ctx.db, companyId);
    if (cleanText(name, 80) !== companyOf(chart).name) throw new OrgError('name', 'Type the company’s name to delete it.');
    const photos = Object.values(chart.person).map((p) => p.photo).filter((photo) => photo.startsWith('photos/'));
    await ctx.db.delete(t.company).where(eq(t.company.id, companyId));
    if (photos.length) await ctx.storage.delete(photos.map((photo) => photoKey(companyId, photo))).catch(() => undefined);
    return {};
  },

  // Changes to the real chart

  async commit(ctx: Ctx, { companyId, ops }: In<{ ops: Op[] }>) {
    const { viewer, user } = await enter(ctx, companyId);
    if (!Array.isArray(ops) || !ops.length || ops.length > 200) throw new OrgError('op', 'There is nothing to save.');
    checkPhotos(ops);
    const done = await save(ctx, companyId, user, (chart) => {
      for (const op of ops)
        if (!mayDo(chart, viewer, op))
          throw new OrgError('role', viewer.role === 'member' ? 'You can change your own page. Ask an admin for the rest.' : 'You can change the pages of people in your own team. Ask an admin for the rest.');
      return applyOps(chart, ops);
    });
    return { seq: done.seq, change: done.change && redactChange(done.chart, viewer, done.change) };
  },

  async importList(ctx: Ctx, { companyId, input }: In<{ input: ImportInput }>) {
    const { user } = await enter(ctx, companyId, 'admin');
    if (!Array.isArray(input?.rows) || input.rows.length > config.limits.people + 1000) throw new OrgError('limit', 'This list is too long.');
    const done = await save(ctx, companyId, user, (chart) => {
      // The list is read again here: the browser's preview is not trusted.
      const plan = planImport(chart, input);
      const stop = plan.problems.find((problem) => problem.kind === 'stop');
      if (stop) throw new OrgError('import', stop.say);
      return { patches: cleanPatches(plan.patches), say: `Imported a list: ${plan.added.length} added, ${plan.updated.length} updated${input.removeMissing ? `, ${plan.missing.length} removed` : ''}` };
    });
    return { seq: done.seq };
  },

  async history(ctx: Ctx, { companyId }: In<object>) {
    const { viewer, user } = await enter(ctx, companyId);
    const [{ chart }, changes] = await Promise.all([loadChart(ctx.db, companyId), loadChanges(ctx.db, companyId, config.limits.changesShown)]);
    return changes.flatMap(({ byId, ...change }) => {
      const shown = redactChange(chart, viewer, change);
      return shown ? [{ ...shown, mine: byId === user.id }] : [];
    });
  },

  async chartOn(ctx: Ctx, { companyId, at }: In<{ at: string }>) {
    const { viewer } = await enter(ctx, companyId);
    if (Number.isNaN(Date.parse(at))) throw new OrgError('date', 'Choose a date.');
    const moment = iso(new Date(at));
    const [{ chart }, later] = await Promise.all([loadChart(ctx.db, companyId), loadChangesAfter(ctx.db, companyId, moment)]);
    // Today's levels decide, even for a day when the rules were looser.
    return { chart: redact(chartAt(chart, later, moment), viewer, chart) };
  },

  async undo(ctx: Ctx, { companyId, changeId }: In<{ changeId: string }>) {
    const { viewer, user } = await enter(ctx, companyId);
    const change = await loadChange(ctx.db, companyId, String(changeId));
    if (!change) throw new OrgError('gone', 'This change is no longer in the list.');
    if (viewer.role !== 'admin' && change.byId !== user.id) throw new OrgError('role', 'You can undo your own changes. Ask an admin for the rest.');
    const done = await save(ctx, companyId, user, async (chart) => {
      const now = await loadChange(ctx.db, companyId, change.id);
      const patches = undoPatches(chart, now!);
      // Someone who lost a right since then can't use undo to get around it.
      if (viewer.role !== 'admin')
        for (const patch of patches)
          if (patch.t !== 'person' || !patch.a || !patch.b || !mayDo(chart, viewer, { op: 'editPerson', id: patch.id, set: patch.a }))
            throw new OrgError('role', 'You can no longer change this. Ask an admin.');
      return {
        patches,
        say: `Undid: ${change.say}`,
        undoes: change.id,
        extra: (id) => [ctx.db.update(t.change).set({ undoneBy: id }).where(and(eq(t.change.companyId, companyId), eq(t.change.id, change.id)))]
      };
    });
    return { seq: done.seq };
  },

  // Portraits

  async putPhoto(ctx: Ctx, input: In<{ personId: string; alt: string; file: File }>) {
    const { companyId, personId, file } = input;
    const { viewer, user } = await enter(ctx, companyId);
    if (!(file instanceof Blob)) throw new OrgError('photo', 'Choose a picture.');
    if (file.size > config.limits.photoBytes) throw new OrgError('photo', 'This picture is over 10 MB. Choose a smaller one.');
    const { chart } = await loadChart(ctx.db, companyId);
    if (!chart.person[personId]) throw new OrgError('gone', 'This person is no longer in the chart.');
    if (!mayDo(chart, viewer, { op: 'editPerson', id: personId, set: { photo: 'x' } })) throw new OrgError('role', 'You can’t change this portrait.');
    const { type, bytes } = stripMetadata(new Uint8Array(await file.arrayBuffer()));
    const photo = `photos/${personId}/${newToken()}`;
    await ctx.storage.put(photoKey(companyId, photo), bytes.buffer, { contentType: type, visibility: 'private' });
    const done = await save(ctx, companyId, user, (now) =>
      applyOps(now, [{ op: 'editPerson', id: personId, set: { photo, photoAlt: cleanText(input.alt, 200) } }])
    );
    return { seq: done.seq, photo };
  },

  /** The picture itself, for members who may see it. */
  async readPhoto(ctx: Ctx, { companyId, photo }: In<{ photo: string }>) {
    const { viewer } = await enter(ctx, companyId);
    const personId = /^photos\/([A-Za-z0-9_-]+)\/[0-9a-f]{32}$/.exec(photo)?.[1];
    if (!personId) throw new OrgError('gone', 'There is no such picture.');
    const { chart } = await loadChart(ctx.db, companyId);
    if (!chart.person[personId] || hiddenFields(chart, viewer, personId).has('photo')) throw new OrgError('no-access', 'There is no such picture.');
    return ctx.storage.get(photoKey(companyId, photo));
  },

  // What-if sheets

  async listSheets(ctx: Ctx, { companyId }: In<object>) {
    const { member, user } = await enter(ctx, companyId);
    await makeDueSheetsReal(ctx, companyId);
    const rows = await ctx.db
      .select()
      .from(t.sheet)
      .where(and(eq(t.sheet.companyId, companyId), sql`(${t.sheet.byId} = ${user.id} or ${t.sheet.id} in (select ${t.sheetShare.sheetId} from ${t.sheetShare} where ${t.sheetShare.memberId} = ${member.id}))`))
      .orderBy(asc(t.sheet.createdAt));
    return Promise.all(rows.reverse().slice(0, 50).map((row) => toSheet(ctx, row)));
  },

  async saveSheet(ctx: Ctx, input: In<{ sheetId?: string; name: string; note?: string; moves: unknown }>) {
    const { companyId } = input;
    const { member, user } = await enter(ctx, companyId, 'manager');
    const name = cleanText(input.name, 80) || 'What-if sheet';
    const note = cleanText(input.note, 400);
    const moves = cleanMoves(input.moves);
    let id = input.sheetId ?? '';
    const first: unknown[] = [];
    if (id) {
      const { row } = await openSheet(ctx, companyId, id, member.id, user.id);
      if (row.byId !== user.id) throw new OrgError('role', 'Only the person who drew this sheet can change it.');
      if (row.status !== 'open') throw new OrgError('sheet', row.status === 'scheduled' ? 'This sheet has a date. Take the date off to change it.' : 'This sheet is finished.');
      first.push(ctx.db.update(t.sheet).set({ name, note, held: '' }).where(eq(t.sheet.id, id)), ctx.db.delete(t.sheetChange).where(eq(t.sheetChange.sheetId, id)));
    } else {
      id = uuid();
      first.push(ctx.db.insert(t.sheet).values({ id, companyId, name, note, byId: user.id, by: user.name, status: 'open', createdAt: ctx.now }));
    }
    await runBatch(ctx.db, [...first, ...insertMany(ctx.db, t.sheetChange, moves.map((move, order) => ({ sheetId: id, id: move.id, order, op: move.op })))]);
    const [row] = await ctx.db.select().from(t.sheet).where(eq(t.sheet.id, id));
    return toSheet(ctx, row!);
  },

  /** People a sheet can be shared with: names only, for managers. */
  async people(ctx: Ctx, { companyId }: In<object>) {
    const { member } = await enter(ctx, companyId, 'manager');
    return (await names(ctx.db, companyId)).filter((row) => row.id !== member.id).map(({ id, name, role }) => ({ id, name, role }));
  },

  async shareSheet(ctx: Ctx, { companyId, sheetId, memberIds }: In<{ sheetId: string; memberIds: string[] }>) {
    const { member, user } = await enter(ctx, companyId, 'manager');
    const { row, shares } = await openSheet(ctx, companyId, sheetId, member.id, user.id);
    if (row.byId !== user.id) throw new OrgError('role', 'Only the person who drew this sheet can share it.');
    const all = await names(ctx.db, companyId);
    const wanted = all.filter((item) => memberIds.includes(item.id) && item.id !== member.id);
    const fresh = wanted.filter((item) => !shares.some((share) => share.memberId === item.id));
    const gone = shares.filter((share) => !wanted.some((item) => item.id === share.memberId));
    await runBatch(ctx.db, [
      ...fresh.map((item) => ctx.db.insert(t.sheetShare).values({ sheetId, memberId: item.id })),
      ...gone.map((share) => ctx.db.delete(t.sheetShare).where(and(eq(t.sheetShare.sheetId, sheetId), eq(t.sheetShare.memberId, share.memberId))))
    ]);
    const { chart } = await loadChart(ctx.db, companyId);
    const moves = await movesOf(ctx.db, sheetId);
    const url = `${ctx.origin}/dashboard/${companyId}/sheets/${sheetId}`;
    const mails: ({ name: string } & Sent)[] = [];
    for (const item of fresh)
      mails.push({
        name: item.name,
        ...(user.emailVerified
          ? await sendMail(ctx.db, ctx.email, sheetMail({ to: item.email, company: companyOf(chart).name, by: user.name, sheet: row.name, moves: plural(moves.length, 'move'), url }), ctx.now)
          : { sent: false, why: 'Confirm your own email address first. Until then, copy the link and send it yourself.' })
      });
    return { sheet: await toSheet(ctx, row), mails, url };
  },

  async planSheet(ctx: Ctx, { companyId, sheetId, day }: In<{ sheetId: string; day: string }>) {
    const { member, user } = await enter(ctx, companyId, 'admin');
    const { row } = await openSheet(ctx, companyId, sheetId, member.id, user.id);
    if (row.status !== 'open' && row.status !== 'scheduled') throw new OrgError('sheet', 'This sheet is finished.');
    const { chart } = await loadChart(ctx.db, companyId);
    if (day) {
      if (!isDay(day) || day <= today(zoneOf(chart), ctx.now)) throw new OrgError('date', 'Choose a day after today, or make the sheet real now.');
      sheetOps(chart, await movesOf(ctx.db, sheetId));
    }
    await ctx.db.update(t.sheet).set({ status: day ? 'scheduled' : 'open', realOn: day, plannedBy: day ? user.name : '', held: '' }).where(eq(t.sheet.id, sheetId));
    const [now] = await ctx.db.select().from(t.sheet).where(eq(t.sheet.id, sheetId));
    return toSheet(ctx, now!);
  },

  async makeReal(ctx: Ctx, { companyId, sheetId }: In<{ sheetId: string }>) {
    const { member, user } = await enter(ctx, companyId, 'admin');
    await openSheet(ctx, companyId, sheetId, member.id, user.id);
    const done = await save(ctx, companyId, user, async (chart) => {
      const { row } = await openSheet(ctx, companyId, sheetId, member.id, user.id);
      if (row.status !== 'open' && row.status !== 'scheduled') throw new OrgError('sheet', 'This sheet is finished.');
      const moves = await movesOf(ctx.db, sheetId);
      if (!moves.length) throw new OrgError('sheet', 'This sheet is empty.');
      const { patches } = applyOps(chart, sheetOps(chart, moves));
      return {
        patches,
        say: `Made the sheet “${row.name}” real: ${plural(moves.length, 'move')}`,
        extra: () => [ctx.db.update(t.sheet).set({ status: 'real', realOn: today(zoneOf(chart), ctx.now), held: '' }).where(eq(t.sheet.id, sheetId))]
      };
    });
    return { seq: done.seq };
  },

  async throwAway(ctx: Ctx, { companyId, sheetId }: In<{ sheetId: string }>) {
    const { member, user } = await enter(ctx, companyId, 'manager');
    const { row } = await openSheet(ctx, companyId, sheetId, member.id, user.id);
    if (row.byId !== user.id) throw new OrgError('role', 'Only the person who drew this sheet can throw it away.');
    if (row.status === 'real') throw new OrgError('sheet', 'This sheet is already real. Undo it in Changes.');
    await ctx.db.update(t.sheet).set({ status: 'thrown away' satisfies SheetStatus, realOn: '', held: '' }).where(eq(t.sheet.id, sheetId));
    return {};
  },

  // Members and invitations

  async members(ctx: Ctx, { companyId }: In<object>) {
    await enter(ctx, companyId, 'admin');
    const [members, invitations] = await Promise.all([
      names(ctx.db, companyId),
      ctx.db
        .select({ id: t.invitation.id, email: t.invitation.email, role: t.invitation.role, expiresAt: t.invitation.expiresAt })
        .from(t.invitation)
        .where(and(eq(t.invitation.companyId, companyId), isNull(t.invitation.usedAt), gt(t.invitation.expiresAt, ctx.now)))
    ]);
    return {
      members: members.map(({ userId: _userId, ...row }) => row),
      invitations: invitations.map((row) => ({ ...row, expiresAt: iso(row.expiresAt) }))
    };
  },

  async invite(ctx: Ctx, input: In<{ email: string; role: MemberRole; personId?: string }>) {
    const { companyId } = input;
    const { user } = await enter(ctx, companyId, 'admin');
    const email = cleanText(input.email, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new OrgError('email', 'Write a whole email address, like ana@example.com.');
    if (!roles.includes(input.role)) throw new OrgError('role', 'Choose admin, manager, or member.');
    const { chart } = await loadChart(ctx.db, companyId);
    if ((await names(ctx.db, companyId)).some((row) => row.email.toLowerCase() === email)) throw new OrgError('double', `${email} already belongs to this company.`);
    const personId = input.personId && chart.person[input.personId]
      ? input.personId
      : (Object.values(chart.person).find((person) => person.email === email)?.id ?? '');
    const token = newToken();
    const expiresAt = new Date(ctx.now.getTime() + config.limits.invitationDays * 864e5);
    await runBatch(ctx.db, [
      // A new invitation takes the place of an older one to the same address.
      ctx.db.delete(t.invitation).where(and(eq(t.invitation.companyId, companyId), eq(t.invitation.email, email), isNull(t.invitation.usedAt))),
      ctx.db.insert(t.invitation).values({ id: uuid(), companyId, tokenHash: await hash(token), email, role: input.role, personId, byName: user.name, createdAt: ctx.now, expiresAt })
    ]);
    const url = `${ctx.origin}/invite/${token}`;
    const mail: Sent = user.emailVerified
      ? await sendMail(ctx.db, ctx.email, invitationMail({ to: email, company: companyOf(chart).name, by: user.name, url, expires: iso(expiresAt).slice(0, 10) }), ctx.now)
      : { sent: false, why: 'Confirm your own email address first. Until then, copy the link and send it yourself.' };
    return { url, email, ...mail };
  },

  async cancelInvitation(ctx: Ctx, { companyId, id }: In<{ id: string }>) {
    await enter(ctx, companyId, 'admin');
    await ctx.db.delete(t.invitation).where(and(eq(t.invitation.companyId, companyId), eq(t.invitation.id, String(id)), isNull(t.invitation.usedAt)));
    return {};
  },

  /** What an invitation says before anyone signs in: enough to decide. */
  async readInvitation(ctx: Ctx, { token }: { token: string }) {
    const [row] = await ctx.db
      .select({ email: t.invitation.email, role: t.invitation.role, by: t.invitation.byName, company: t.company.name, expiresAt: t.invitation.expiresAt, usedAt: t.invitation.usedAt })
      .from(t.invitation)
      .innerJoin(t.company, eq(t.invitation.companyId, t.company.id))
      .where(eq(t.invitation.tokenHash, await hash(String(token))));
    if (!row) return { state: 'gone' as const };
    if (row.usedAt) return { state: 'used' as const };
    if (row.expiresAt <= ctx.now) return { state: 'expired' as const };
    return { state: 'open' as const, email: row.email, role: row.role, by: row.by, company: row.company };
  },

  async acceptInvitation(ctx: Ctx, { token }: { token: string }) {
    const user = signedIn(ctx);
    const tokenHash = await hash(String(token));
    const [row] = await ctx.db.select().from(t.invitation).where(eq(t.invitation.tokenHash, tokenHash));
    if (!row || row.usedAt || row.expiresAt <= ctx.now) throw new OrgError('invitation', 'This invitation has been used, canceled, or is older than 7 days. Ask for a new one.');
    if (row.email !== user.email.toLowerCase()) throw new OrgError('email', `This invitation is for ${row.email}. You are signed in as ${user.email}.`);
    // Only 1 request can turn "not used" into "used".
    const [used] = await ctx.db
      .update(t.invitation)
      .set({ usedAt: ctx.now })
      .where(and(eq(t.invitation.id, row.id), isNull(t.invitation.usedAt)))
      .returning({ id: t.invitation.id });
    if (!used) throw new OrgError('invitation', 'This invitation has already been used.');
    const taken = row.personId
      ? await ctx.db.select({ id: t.member.id }).from(t.member).where(and(eq(t.member.companyId, row.companyId), eq(t.member.personId, row.personId)))
      : [];
    await ctx.db
      .insert(t.member)
      .values({ id: uuid(), companyId: row.companyId, userId: user.id, role: row.role, personId: taken.length ? '' : row.personId, createdAt: ctx.now })
      .onConflictDoNothing();
    return { companyId: row.companyId };
  },

  async setMember(ctx: Ctx, input: In<{ memberId: string; role?: MemberRole; personId?: string }>) {
    const { companyId, memberId } = input;
    await enter(ctx, companyId, 'admin');
    const [row] = await ctx.db.select().from(t.member).where(and(eq(t.member.companyId, companyId), eq(t.member.id, String(memberId))));
    if (!row) throw new OrgError('gone', 'This member is no longer here.');
    if (input.role !== undefined && !roles.includes(input.role)) throw new OrgError('role', 'Choose admin, manager, or member.');
    if (input.role && input.role !== 'admin' && row.role === 'admin') await lastAdmin(ctx.db, companyId, row.id);
    if (input.personId) {
      const { chart } = await loadChart(ctx.db, companyId);
      if (!chart.person[input.personId]) throw new OrgError('gone', 'This person is no longer in the chart.');
      const [other] = await ctx.db.select({ id: t.member.id }).from(t.member).where(and(eq(t.member.companyId, companyId), eq(t.member.personId, input.personId), ne(t.member.id, row.id)));
      if (other) throw new OrgError('double', 'Another account already belongs to this person.');
    }
    await ctx.db.update(t.member).set({ role: input.role ?? row.role, personId: input.personId ?? row.personId }).where(eq(t.member.id, row.id));
    return {};
  },

  async removeMember(ctx: Ctx, { companyId, memberId }: In<{ memberId: string }>) {
    const { member } = await enter(ctx, companyId);
    if (member.role !== 'admin' && member.id !== memberId) throw new OrgError('role', 'Only an admin can do this.');
    const [row] = await ctx.db.select().from(t.member).where(and(eq(t.member.companyId, companyId), eq(t.member.id, String(memberId))));
    if (!row) throw new OrgError('gone', 'This member is no longer here.');
    if (row.role === 'admin') await lastAdmin(ctx.db, companyId, row.id);
    await ctx.db.delete(t.member).where(eq(t.member.id, row.id));
    return {};
  },

  // Links for outsiders

  async links(ctx: Ctx, { companyId }: In<object>) {
    await enter(ctx, companyId, 'admin');
    const rows = await ctx.db.select().from(t.link).where(eq(t.link.companyId, companyId)).orderBy(asc(t.link.createdAt));
    return rows.map((row) => ({ id: row.id, name: row.name, teams: row.teams, on: row.on, url: `${ctx.origin}/view/${row.token}` }));
  },

  async makeLink(ctx: Ctx, { companyId, name, teams }: In<{ name: string; teams: string[] }>) {
    await enter(ctx, companyId, 'admin');
    const { chart } = await loadChart(ctx.db, companyId);
    const chosen = (Array.isArray(teams) ? teams : []).filter((id) => chart.team[id]);
    if (!chosen.length) throw new OrgError('teams', 'Choose at least 1 team to show.');
    const count = await ctx.db.select({ id: t.link.id }).from(t.link).where(eq(t.link.companyId, companyId));
    if (count.length >= 50) throw new OrgError('limit', 'A company can have up to 50 links. Delete 1 first.');
    await ctx.db.insert(t.link).values({ id: uuid(), companyId, token: newToken(), name: cleanText(name, 80) || 'Link', teams: chosen, on: true, createdAt: ctx.now });
    return {};
  },

  async setLink(ctx: Ctx, input: In<{ id: string; on?: boolean; teams?: string[] }>) {
    await enter(ctx, input.companyId, 'admin');
    const where = and(eq(t.link.companyId, input.companyId), eq(t.link.id, String(input.id)));
    const set = { ...(typeof input.on === 'boolean' && { on: input.on }), ...(Array.isArray(input.teams) && input.teams.length && { teams: input.teams.map(String) }) };
    if (Object.keys(set).length) await ctx.db.update(t.link).set(set).where(where);
    return {};
  },

  async deleteLink(ctx: Ctx, { companyId, id }: In<{ id: string }>) {
    await enter(ctx, companyId, 'admin');
    await ctx.db.delete(t.link).where(and(eq(t.link.companyId, companyId), eq(t.link.id, String(id))));
    return {};
  },

  /** No account needed: names, job titles, and the teams an admin chose. */
  async outside(ctx: Ctx, { token }: { token: string }) {
    const row = await linkFor(ctx.db, token);
    if (!row) return null;
    await makeDueSheetsReal(ctx, row.companyId);
    const { chart } = await loadChart(ctx.db, row.companyId);
    return { chart: outsideChart(chart, row.teams) };
  }
};

export type Service = typeof service;
export type Action = keyof Service;
