import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { change, emailDay, invitation, link, user } from '~/db/schema';
import { config } from '~/lanyard.config';
import { SvgPainter } from '~/draw/svg';
import { drawPlan } from '~/draw/plan';
import { layoutPlan } from '~/draw/plan-layout';
import { chartCsv } from '~/org/csv';
import { checkChart } from '~/org/draft';
import { indexOf } from '~/org/query';
import { matchPerson, searchPeople } from '~/org/search';
import { ask } from '~/org/ask';
import type { MemberRole } from '~/org/types';
import { sample } from '~/sample';
import { stripMetadata } from '~/server/files';
import { type Action, type Ctx, newToken, service, startOfDay } from '~/server/service';
import { randomCompany } from './random';
import { world } from './d1';

type World = ReturnType<typeof world>;
let w: World;
let companyId: string;
let other: string;
const { chart, changes } = sample('2026-12-29');

/** Invites and accepts, as people would. */
async function join(name: string, role: MemberRole, personId = '', company = companyId, admin = 'Ada') {
  await w.add(name);
  const { url } = await service.invite(w.as(admin), { companyId: company, email: `${name.toLowerCase()}@example.com`, role, personId });
  await service.acceptInvitation(w.as(name), { token: url.split('/').pop()! });
}
const memberId = async (name: string) => (await service.members(w.as('Ada'), { companyId })).members.find((m) => m.name === name)!.id;

beforeEach(async () => {
  w = world();
  await w.add('Ada');
  await w.add('Zed');
  ({ companyId } = await service.createCompany(w.as('Ada'), { key: 'k1', chart, changes }));
  ({ companyId: other } = await service.createCompany(w.as('Zed'), { key: 'k1', chart: randomCompany(7, 12) }));
  await join('Marcus', 'manager', 'marcus');
  await join('Joel', 'member', 'joel');
});

// What each action needs, called with real IDs. New actions must be added here.
const inputs = async (): Promise<Record<Exclude<Action, 'listCompanies' | 'createCompany' | 'readInvitation' | 'acceptInvitation' | 'outside' | 'sendConfirmation' | 'sendReset'>, { input: object; least: MemberRole }>> => {
  const mine = await service.saveSheet(w.as('Ada'), { companyId, name: 'S', moves: [{ id: 'm', op: { op: 'setBoss', id: 'joel', bossId: 'callum' } }] });
  const joel = await memberId('Joel');
  return {
    getCompany: { input: {}, least: 'member' },
    deleteCompany: { input: { name: 'Wrong' }, least: 'admin' },
    commit: { input: { ops: [{ op: 'setTitle', id: 'ruth', title: 'Queen' }] }, least: 'admin' },
    importList: { input: { input: { rows: [['Name'], ['Ana']], mapping: ['name'], hasHead: true, fixes: {}, removeMissing: false } }, least: 'admin' },
    history: { input: {}, least: 'member' },
    chartOn: { input: { at: '2026-06-01' }, least: 'member' },
    undo: { input: { changeId: 'sample-renata' }, least: 'admin' },
    putPhoto: { input: { personId: 'ruth', alt: '', file: new File([webp()], 'a.webp') }, least: 'admin' },
    readPhoto: { input: { photo: `photos/ruth/${'a'.repeat(32)}` }, least: 'member' },
    listSheets: { input: {}, least: 'member' },
    saveSheet: { input: { name: 'x', moves: [] }, least: 'manager' },
    people: { input: {}, least: 'manager' },
    shareSheet: { input: { sheetId: mine.id, memberIds: [] }, least: 'admin' },
    planSheet: { input: { sheetId: mine.id, day: '2027-01-15' }, least: 'admin' },
    makeReal: { input: { sheetId: mine.id }, least: 'admin' },
    throwAway: { input: { sheetId: mine.id }, least: 'admin' },
    members: { input: {}, least: 'admin' },
    invite: { input: { email: 'new@example.com', role: 'member' }, least: 'admin' },
    cancelInvitation: { input: { id: 'x' }, least: 'admin' },
    setMember: { input: { memberId: joel, role: 'manager' }, least: 'admin' },
    removeMember: { input: { memberId: await memberId('Ada') }, least: 'admin' },
    links: { input: {}, least: 'admin' },
    makeLink: { input: { name: 'x', teams: ['bridge'] }, least: 'admin' },
    setLink: { input: { id: 'x', on: false }, least: 'admin' },
    deleteLink: { input: { id: 'x' }, least: 'admin' }
  };
};
const run = (ctx: Ctx, action: string, input: object) => (service[action as Action] as (ctx: Ctx, input: unknown) => Promise<unknown>)(ctx, { companyId, ...input });

describe('roles', () => {
  it('every action is in the table below or needs no company', () => {
    expect(new Set(Object.keys(service)).size).toBe(32);
  });
  it('refuses strangers, visitors, removed members, and lower roles in every action', async () => {
    const table = await inputs();
    expect(Object.keys(table)).toHaveLength(25);
    await w.add('Gone');
    await join('Leaver', 'admin');
    await service.removeMember(w.as('Ada'), { companyId, memberId: await memberId('Leaver') });
    for (const [action, { input, least }] of Object.entries(table)) {
      await expect(run(w.as(null), action, input), `${action}, visitor`).rejects.toMatchObject({ code: 'signed-out' });
      for (const name of ['Zed', 'Gone', 'Leaver'])
        await expect(run(w.as(name), action, input), `${action}, ${name}`).rejects.toMatchObject({ code: 'no-access' });
      if (least !== 'member') await expect(run(w.as('Joel'), action, input), `${action}, member`).rejects.toMatchObject({ name: 'OrgError' });
      if (least === 'admin') await expect(run(w.as('Marcus'), action, input), `${action}, manager`).rejects.toMatchObject({ name: 'OrgError' });
    }
  });
  it('a member changes their own page only, and only the parts that are theirs', async () => {
    const joel = w.as('Joel');
    await service.commit(joel, { companyId, ops: [{ op: 'editPerson', id: 'joel', set: { ask: ['pumps'], phone: '1' } }] });
    for (const ops of [
      [{ op: 'editPerson' as const, id: 'amara', set: { ask: ['x'] } }],
      [{ op: 'editPerson' as const, id: 'joel', set: { start: '2020-01-01' } }],
      [{ op: 'editPerson' as const, id: 'joel', set: { leave: { until: '', cover: '' } } }],
      [{ op: 'setTitle' as const, id: 'joel', title: 'Captain' }],
      [{ op: 'setBoss' as const, id: 'joel', bossId: 'ruth' }],
      [{ op: 'setLevel' as const, field: 'phone' as const, level: 'everyone' as const }]
    ]) await expect(service.commit(joel, { companyId, ops })).rejects.toMatchObject({ code: 'role' });
  });
  it('a manager changes details in their own team only, and never the structure', async () => {
    const marcus = w.as('Marcus');
    await service.commit(marcus, { companyId, ops: [{ op: 'editPerson', id: 'joel', set: { leave: { until: '2027-02-01', cover: 'anton' } } }, { op: 'setTitle', id: 'joel', title: 'Chief Engineer' }] });
    await expect(service.commit(marcus, { companyId, ops: [{ op: 'editPerson', id: 'keiko', set: { hours: 'x' } }] })).rejects.toMatchObject({ code: 'role' });
    await expect(service.commit(marcus, { companyId, ops: [{ op: 'movePerson', id: 'joel', teamId: 'alder', bossId: 'callum' }] })).rejects.toMatchObject({ code: 'role' });
    await expect(service.commit(marcus, { companyId, ops: [{ op: 'editPerson', id: 'marcus', set: { start: '2001-01-01' } }] })).rejects.toMatchObject({ code: 'role' });
  });
  it('a company always keeps an admin', async () => {
    await expect(service.setMember(w.as('Ada'), { companyId, memberId: await memberId('Ada'), role: 'member' })).rejects.toMatchObject({ code: 'last-admin' });
    await expect(service.removeMember(w.as('Ada'), { companyId, memberId: await memberId('Ada') })).rejects.toMatchObject({ code: 'last-admin' });
    // Anyone else may leave.
    await service.removeMember(w.as('Joel'), { companyId, memberId: await memberId('Joel') });
    await expect(service.getCompany(w.as('Joel'), { companyId })).rejects.toMatchObject({ code: 'no-access' });
  });
});

describe('codes by email', () => {
  it('go to the signed-in address, and a reset never tells who has an account', async () => {
    await w.add('Newt', false);
    await expect(service.sendConfirmation(w.as(null), {})).rejects.toMatchObject({ code: 'signed-out' });
    expect(await service.sendConfirmation(w.as('Newt'), {})).toEqual({ sent: true, why: '' });
    expect(w.codes.at(-1)).toEqual({ email: 'newt@example.com', type: 'email-verification' });
    const before = w.codes.length;
    const known = await service.sendReset(w.as(null), { email: 'Newt@Example.com' });
    const unknown = await service.sendReset(w.as(null), { email: 'nobody@example.com' });
    expect(known).toEqual(unknown);
    expect(w.codes.length).toBe(before + 1);
    w.state.mailFails = true;
    expect(await service.sendReset(w.as(null), { email: 'newt@example.com' })).toEqual(unknown);
    expect(await service.sendConfirmation(w.as('Newt'), {})).toMatchObject({ sent: false });
    w.state.mailFails = false;
  });
});

describe('field levels', () => {
  // Values that must never reach a member, for people outside their own page.
  const secrets = () => [chart.person.keiko!.phone, chart.person.keiko!.birthday, 'TF-084', 'SECRET-COVER'];
  it('hidden fields are in no answer, search, export, picture, or history', async () => {
    const ada = w.as('Ada');
    await service.commit(ada, { companyId, ops: [
      { op: 'editPerson', id: 'keiko', set: { phone: 'SECRET-PHONE', birthday: '02-29', employeeId: 'SECRET-ID', leave: { until: '2027-07-07', cover: 'dale' } } },
      { op: 'editPerson', id: 'joel', set: { phone: 'JOEL-PHONE' } }
    ] });
    await service.commit(ada, { companyId, ops: [{ op: 'editPerson', id: 'keiko', set: { phone: 'SECRET-PHONE-2' } }] });
    const secret = /SECRET|02-29|2027-07-07/;
    for (const name of ['Joel', 'Marcus']) {
      const ctx = w.as(name);
      const seen = await service.getCompany(ctx, { companyId });
      const answers = [
        seen,
        await service.history(ctx, { companyId }),
        await service.chartOn(ctx, { companyId, at: '2026-12-29T23:00:00Z' }),
        await service.chartOn(ctx, { companyId, at: '2026-06-01T00:00:00Z' }),
        await service.listSheets(ctx, { companyId }),
        await service.commit(ctx, { companyId, ops: [{ op: 'editPerson', id: 'joel', set: { ask: [name] } }] })
      ];
      for (const [i, answer] of answers.entries()) expect(JSON.stringify(answer), `${name}, answer ${i}`).not.toMatch(secret);
      expect(chartCsv(seen.chart)).not.toMatch(secret);
      expect(searchPeople(seen.chart, { q: 'SECRET-PHONE' })).toEqual([]);
      expect(matchPerson(seen.chart, seen.chart.person.keiko!, 'secret')).toBe(0);
      expect(JSON.stringify(ask(seen.chart, 'broken radar'))).not.toMatch(/leave|2027/);
      const picture = new SvgPainter();
      drawPlan(picture, seen.chart, layoutPlan(seen.chart, 1.7), { k: 2.4, x: 0, y: 0 });
      expect(picture.body()).not.toMatch(secret);
      // Their own details, and for a manager their team's, are there.
      expect(seen.chart.person.joel!.phone).toBe('JOEL-PHONE');
    }
    expect((await service.getCompany(w.as('Joel'), { companyId })).chart.person.amara!.phone).toBe('');
    expect((await service.getCompany(w.as('Marcus'), { companyId })).chart.person.amara!.phone).not.toBe('');
    expect(JSON.stringify(await service.getCompany(w.as('Joel'), { companyId }))).not.toContain(secrets()[0]);
    expect((await service.getCompany(ada, { companyId })).chart.person.keiko!.phone).toBe('SECRET-PHONE-2');
  });
  it('a level that is tightened also hides the past', async () => {
    await service.commit(w.as('Ada'), { companyId, ops: [{ op: 'setLevel', field: 'hours', level: 'admins' }] });
    const old = await service.chartOn(w.as('Joel'), { companyId, at: '2026-06-01T00:00:00Z' });
    expect(Object.values(old.chart.person).every((p) => p.hours === '')).toBe(true);
    await expect(service.commit(w.as('Joel'), { companyId, ops: [{ op: 'editPerson', id: 'joel', set: { hours: 'x' } }] })).rejects.toMatchObject({ code: 'role' });
  });
  it('hides portraits too, down to the file', async () => {
    const { photo } = await service.putPhoto(w.as('Ada'), { companyId, personId: 'keiko', alt: '', file: new File([webp()], 'a.webp') });
    expect(await service.readPhoto(w.as('Joel'), { companyId, photo })).toBeTruthy();
    await service.commit(w.as('Ada'), { companyId, ops: [{ op: 'setLevel', field: 'photo', level: 'admins' }] });
    await expect(service.readPhoto(w.as('Joel'), { companyId, photo })).rejects.toMatchObject({ code: 'no-access' });
    expect(JSON.stringify(await service.getCompany(w.as('Joel'), { companyId }))).not.toContain(photo);
    await expect(service.readPhoto(w.as('Zed'), { companyId, photo })).rejects.toMatchObject({ code: 'no-access' });
    await expect(service.readPhoto(w.as('Zed'), { companyId: other, photo })).rejects.toMatchObject({ code: 'no-access' });
  });
});

describe('links for outsiders', () => {
  it('show only names, job titles, and chosen teams, and stop when turned off', async () => {
    const ada = w.as('Ada');
    await service.makeLink(ada, { companyId, name: 'Board', teams: ['bridge', 'radar'] });
    const [made] = await service.links(ada, { companyId });
    const token = made!.url.split('/').pop()!;
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    const seen = (await service.outside(w.as(null), { token }))!;
    expect(Object.keys(seen.chart.team).sort()).toEqual(['bridge', 'radar']);
    const text = JSON.stringify(seen);
    for (const hidden of ['Tobias', 'tolliver.example', '503-555', 'portraits/', 'broken radar', 'TF-', 'Contractor', 'contractor', 'Mon to Fri', 'marcus', 'Halifax'])
      expect(text, hidden).not.toContain(hidden);
    expect(checkChart(seen.chart)).toBeNull();
    // Harlan isn't shown, so Keiko reports to the next boss who is.
    expect(indexOf(seen.chart).managerOf('keiko')).toBe('ruth');
    await service.setLink(ada, { companyId, id: made!.id, on: false });
    expect(await service.outside(w.as(null), { token })).toBeNull();
    await service.setLink(ada, { companyId, id: made!.id, on: true });
    expect(await service.outside(w.as(null), { token })).not.toBeNull();
    for (const bad of ['', 'x', newToken(), `${token}'--`, null]) expect(await service.outside(w.as(null), { token: bad as string })).toBeNull();
  });
});

describe('1 company never reaches another', () => {
  it('with borrowed IDs of people, sheets, links, members, or invitations', async () => {
    const zed = w.as('Zed');
    const before = JSON.stringify(await service.getCompany(w.as('Ada'), { companyId }));
    const mine = await service.saveSheet(w.as('Ada'), { companyId, name: 'S', moves: [] });
    await service.makeLink(w.as('Ada'), { companyId, name: 'L', teams: ['bridge'] });
    const [made] = await w.db.select().from(link);
    await expect(service.commit(zed, { companyId: other, ops: [{ op: 'editPerson', id: 'ruth', set: { name: 'Hacked' } }] })).rejects.toMatchObject({ code: 'gone' });
    for (const action of ['shareSheet', 'planSheet', 'makeReal', 'throwAway', 'saveSheet'])
      await expect(run(zed, action, { companyId: other, sheetId: mine.id, name: 'x', moves: [], memberIds: [], day: '2027-05-05' }), action).rejects.toMatchObject({ code: 'no-access' });
    await service.setLink(zed, { companyId: other, id: made!.id, on: false });
    await service.deleteLink(zed, { companyId: other, id: made!.id });
    expect((await service.links(w.as('Ada'), { companyId }))[0]!.on).toBe(true);
    await expect(service.setMember(zed, { companyId: other, memberId: await memberId('Joel'), role: 'admin' })).rejects.toMatchObject({ code: 'gone' });
    await expect(service.undo(zed, { companyId: other, changeId: 'sample-renata' })).rejects.toMatchObject({ code: 'gone' });
    // The same IDs in 2 companies are 2 different people.
    const copy = await service.createCompany(zed, { key: 'copy', chart });
    await service.commit(zed, { companyId: copy.companyId, ops: [{ op: 'removePerson', id: 'ruth' }] });
    expect(JSON.stringify(await service.getCompany(w.as('Ada'), { companyId }))).toBe(before);
  });
});

describe('changes', () => {
  it('keep who, when, and what was there before, and can be undone', async () => {
    const ada = w.as('Ada');
    const before = (await service.getCompany(ada, { companyId })).chart;
    expect(before).toEqual(chart);
    await service.commit(ada, { companyId, ops: [{ op: 'movePerson', id: 'joel', teamId: 'alder', bossId: 'callum' }] });
    const [last] = await service.history(ada, { companyId });
    expect(last).toMatchObject({ by: 'Ada', at: w.state.now.toISOString(), say: 'Moved Joel Kangas to MV Alder, reporting to Callum Reid' });
    expect(last!.patches.find((p) => p.t === 'line' && p.b)!.b).toMatchObject({ to: 'amara' });
    await service.undo(ada, { companyId, changeId: last!.id });
    expect((await service.getCompany(ada, { companyId })).chart).toEqual(before);
    await expect(service.undo(ada, { companyId, changeId: last!.id })).rejects.toThrow(/already been undone/);
    const [undone] = await service.history(ada, { companyId });
    await service.undo(ada, { companyId, changeId: undone!.id });
    expect(indexOf((await service.getCompany(ada, { companyId })).chart).teamOf('joel')!.id).toBe('alder');
  });
  it('members undo their own changes, not others’', async () => {
    await service.commit(w.as('Ada'), { companyId, ops: [{ op: 'editPerson', id: 'joel', set: { hours: 'x' } }] });
    const [ada] = await service.history(w.as('Joel'), { companyId });
    await expect(service.undo(w.as('Joel'), { companyId, changeId: ada!.id })).rejects.toMatchObject({ code: 'role' });
    await service.commit(w.as('Joel'), { companyId, ops: [{ op: 'editPerson', id: 'joel', set: { hours: 'y' } }] });
    const [own] = await service.history(w.as('Joel'), { companyId });
    await service.undo(w.as('Joel'), { companyId, changeId: own!.id });
    expect((await service.getCompany(w.as('Joel'), { companyId })).chart.person.joel!.hours).toBe('x');
  });
  it('show the chart on an earlier date, also from before it was online', async () => {
    const march = await service.chartOn(w.as('Ada'), { companyId, at: '2026-03-05T23:59:59Z' });
    expect(march.chart.person.walter!.name).toBe('Walter Bloom');
    expect(checkChart(march.chart)).toBeNull();
  });
  it('2 people saving at once both get in, 1 after the other', async () => {
    const ada = w.as('Ada');
    await Promise.all(['a', 'b', 'c'].map((hours, i) => service.commit(ada, { companyId, ops: [{ op: 'editPerson', id: ['joel', 'keiko', 'ruth'][i]!, set: { hours } }] })));
    const now = (await service.getCompany(ada, { companyId })).chart;
    expect([now.person.joel!.hours, now.person.keiko!.hours, now.person.ruth!.hours]).toEqual(['a', 'b', 'c']);
    const rows = await w.db.select({ seq: change.seq }).from(change).where(eq(change.companyId, companyId));
    expect(new Set(rows.map((r) => r.seq)).size).toBe(rows.length);
  });
  it('circles are refused on the server', async () => {
    await expect(service.commit(w.as('Ada'), { companyId, ops: [{ op: 'setBoss', id: 'ruth', bossId: 'joel' }] })).rejects.toThrow(/Ruth Tolliver → Joel Kangas|circle/);
  });
  it('an import runs again on the server and refuses a bad list', async () => {
    const input = (rows: string[][]) => ({ rows, mapping: ['name' as const, 'title' as const, 'team' as const, 'boss' as const], hasHead: true, fixes: {}, removeMissing: false });
    await expect(service.importList(w.as('Ada'), { companyId, input: input([['Name', 'Title', 'Team', 'Boss'], ['Al', 'x', 'Dock', 'Nobody Known']]) })).rejects.toThrow(/isn’t on the list/);
    const big = Array.from({ length: 1000 }, (_, i) => [`Worker ${i}`, 'Hand', `Dock ${i % 30}`, 'Ruth Tolliver']);
    await service.importList(w.as('Ada'), { companyId, input: input([['Name', 'Title', 'Team', 'Boss'], ...big]) });
    const { chart: now } = await service.getCompany(w.as('Ada'), { companyId });
    expect(Object.keys(now.person)).toHaveLength(1118);
    expect(now.person.joel).toEqual(chart.person.joel);
    const [last] = await service.history(w.as('Ada'), { companyId });
    await service.undo(w.as('Ada'), { companyId, changeId: last!.id });
    expect((await service.getCompany(w.as('Ada'), { companyId })).chart).toEqual(chart);
  });
});

describe('what-if sheets', () => {
  const moves = [{ id: 'm1', op: { op: 'moveTeam' as const, id: 'dispatch', parentId: 'terminals', was: { parentId: 'marine' } } }];
  it('stay private, never touch the chart, and become real once', async () => {
    const ada = w.as('Ada');
    const made = await service.saveSheet(ada, { companyId, name: 'Spring', moves });
    expect((await service.getCompany(ada, { companyId })).chart).toEqual(chart);
    expect(await service.listSheets(w.as('Marcus'), { companyId })).toEqual([]);
    const shared = await service.shareSheet(ada, { companyId, sheetId: made.id, memberIds: [await memberId('Marcus')] });
    expect(shared.mails).toEqual([{ name: 'Marcus', sent: true, why: '' }]);
    expect(await service.listSheets(w.as('Marcus'), { companyId })).toHaveLength(1);
    expect(await service.listSheets(w.as('Joel'), { companyId })).toEqual([]);
    await expect(service.makeReal(w.as('Marcus'), { companyId, sheetId: made.id })).rejects.toMatchObject({ code: 'role' });
    // The real chart moves on in the meantime.
    await service.commit(ada, { companyId, ops: [{ op: 'editTeam', id: 'dispatch', set: { name: 'Control Room' } }] });
    await service.makeReal(ada, { companyId, sheetId: made.id });
    const now = (await service.getCompany(ada, { companyId })).chart;
    expect(now.team.dispatch).toMatchObject({ parentId: 'terminals', name: 'Control Room' });
    expect(indexOf(now).managerOf('bettina')).toBe('carla');
    await expect(service.makeReal(ada, { companyId, sheetId: made.id })).rejects.toThrow(/finished/);
  });
  it('become real on their day, dated to that morning, without a timer', async () => {
    const ada = w.as('Ada');
    const made = await service.saveSheet(ada, { companyId, name: 'New year', moves });
    await expect(service.planSheet(ada, { companyId, sheetId: made.id, day: '2026-12-29' })).rejects.toThrow(/after today/);
    await service.planSheet(ada, { companyId, sheetId: made.id, day: '2027-01-15' });
    w.state.now = new Date('2027-01-15T07:30:00Z');
    expect((await service.getCompany(w.as('Joel'), { companyId })).chart.team.dispatch!.parentId).toBe('marine');
    w.state.now = new Date('2027-01-18T12:00:00Z');
    expect((await service.getCompany(w.as('Joel'), { companyId })).chart.team.dispatch!.parentId).toBe('terminals');
    const [last] = await service.history(w.as('Ada'), { companyId });
    expect(last).toMatchObject({ at: '2027-01-15T08:00:00.000Z', by: 'Ada' });
    expect((await service.chartOn(w.as('Ada'), { companyId, at: '2027-01-15T07:59:00Z' })).chart.team.dispatch!.parentId).toBe('marine');
  });
  it('wait and say why when their day comes and they no longer fit', async () => {
    const ada = w.as('Ada');
    const made = await service.saveSheet(ada, { companyId, name: 'Late', moves });
    await service.planSheet(ada, { companyId, sheetId: made.id, day: '2027-01-15' });
    await service.commit(ada, { companyId, ops: [{ op: 'removeTeam', id: 'dispatch' }] });
    w.state.now = new Date('2027-01-16T12:00:00Z');
    const before = await service.getCompany(w.as('Ada'), { companyId });
    const [held] = await service.listSheets(w.as('Ada'), { companyId });
    expect(held).toMatchObject({ status: 'open', realOn: '2027-01-15', held: expect.stringContaining('the chart has changed since') });
    expect((await service.getCompany(w.as('Ada'), { companyId })).seq).toBe(before.seq);
  });
});

describe('invitations', () => {
  it('work once, for 1 address, for 7 days', async () => {
    await w.add('Bo');
    await w.add('Eve');
    const { url } = await service.invite(w.as('Ada'), { companyId, email: 'bo@example.com', role: 'member' });
    const token = url.split('/').pop()!;
    const [row] = await w.db.select().from(invitation).where(eq(invitation.email, 'bo@example.com'));
    expect(JSON.stringify(row)).not.toContain(token);
    await expect(service.acceptInvitation(w.as('Eve'), { token })).rejects.toMatchObject({ code: 'email' });
    expect(await service.readInvitation(w.as(null), { token })).toMatchObject({ state: 'open', company: 'Tolliver Ferries' });
    await service.acceptInvitation(w.as('Bo'), { token });
    await expect(service.acceptInvitation(w.as('Bo'), { token })).rejects.toMatchObject({ code: 'invitation' });
    await service.removeMember(w.as('Ada'), { companyId, memberId: await memberId('Bo') });
    await expect(service.acceptInvitation(w.as('Bo'), { token })).rejects.toMatchObject({ code: 'invitation' });
    const late = await service.invite(w.as('Ada'), { companyId, email: 'eve@example.com', role: 'member' });
    w.state.now = new Date(w.state.now.getTime() + 7 * 864e5 + 1000);
    expect(await service.readInvitation(w.as(null), { token: late.url.split('/').pop()! })).toEqual({ state: 'expired' });
    await expect(service.acceptInvitation(w.as('Eve'), { token: late.url.split('/').pop()! })).rejects.toMatchObject({ code: 'invitation' });
  });
});

describe('email', () => {
  it('stops at 80 a day, and the action is saved anyway', async () => {
    await w.db.delete(emailDay);
    await w.db.insert(emailDay).values({ day: '2026-12-29', count: config.limits.emailsPerDay - 1 });
    const sent = w.mails.length;
    expect(await service.invite(w.as('Ada'), { companyId, email: 'one@example.com', role: 'member' })).toMatchObject({ sent: true });
    const next = await service.invite(w.as('Ada'), { companyId, email: 'two@example.com', role: 'member' });
    expect(next).toMatchObject({ sent: false, url: expect.stringContaining('/invite/') });
    expect(w.mails.length).toBe(sent + 1);
    expect((await service.members(w.as('Ada'), { companyId })).invitations).toHaveLength(2);
    w.state.now = new Date('2026-12-30T18:00:00Z');
    w.state.mailFails = true;
    expect(await service.invite(w.as('Ada'), { companyId, email: 'three@example.com', role: 'member' })).toMatchObject({ sent: false });
    expect((await service.members(w.as('Ada'), { companyId })).invitations).toHaveLength(3);
  });
  it('names in emails can’t carry tags', async () => {
    await w.db.update(user).set({ name: 'x' }).where(eq(user.id, 'user-Ada'));
    w.users.get('Ada')!.name = '<b onmouseover=alert(1)>Ada</b>';
    await service.invite(w.as('Ada'), { companyId, email: 'one@example.com', role: 'member' });
    expect(w.mails.at(-1)!.html).not.toMatch(/<b |onmouseover=alert\(1\)>/);
    expect(w.mails.at(-1)!.subject).not.toContain('<');
  });
});

describe('signing up', () => {
  it('keeps the chart, its history, and its sheets, and doesn’t double them', async () => {
    await w.add('Nia');
    const nia = w.as('Nia');
    const upload = { key: 'browser-1', chart, changes, sheets: [{ name: 'Idea', moves: [{ id: 'm', op: { op: 'setBoss', id: 'joel', bossId: 'callum' } }] }] };
    const [a, b] = await Promise.all([service.createCompany(nia, upload), service.createCompany(nia, upload)]);
    expect(a.companyId).toBe(b.companyId);
    expect(await service.listCompanies(nia, {})).toMatchObject([{ people: 118, role: 'admin' }]);
    const saved = await service.getCompany(nia, { companyId: a.companyId });
    expect(saved.chart).toEqual(chart);
    expect(await service.history(nia, { companyId: a.companyId })).toHaveLength(changes.length + 1);
    const [idea] = await service.listSheets(nia, { companyId: a.companyId });
    expect(idea).toMatchObject({ name: 'Idea', moves: upload.sheets[0]!.moves });
  });
  it('refuses a broken upload without leaving half of it', async () => {
    const broken = structuredClone(chart);
    broken.line['line-ruth'] = { id: 'line-ruth', from: 'ruth', to: 'joel', kind: 'main', note: '' };
    await w.add('Nia');
    await expect(service.createCompany(w.as('Nia'), { key: 'z', chart: broken })).rejects.toThrow(/circle/);
    expect(await service.listCompanies(w.as('Nia'), {})).toEqual([]);
  });
  it('every random company survives the database unchanged', async () => {
    await w.add('Nia');
    for (const seed of [1, 2, 3, 4, 5]) {
      const made = randomCompany(seed);
      const { companyId: id } = await service.createCompany(w.as('Nia'), { key: String(seed), chart: made });
      const { level: _, ...saved } = (await service.getCompany(w.as('Nia'), { companyId: id })).chart;
      const { level: __, ...sent } = made;
      expect(saved).toEqual(sent);
    }
  });
});

/** The smallest WebP container, with a camera-data chunk to take out. */
function webp(): Uint8Array<ArrayBuffer> {
  const chunk = (name: string, body: number[]) => [...name].map((c) => c.charCodeAt(0)).concat([body.length, 0, 0, 0], body, body.length % 2 ? [0] : []);
  const inner = [...chunk('VP8X', [0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...chunk('VP8 ', [1, 2, 3, 4]), ...chunk('EXIF', [...'GPSLatitude'].map((c) => c.charCodeAt(0)))];
  return new Uint8Array([...[...'RIFF'].map((c) => c.charCodeAt(0)), inner.length + 4, 0, 0, 0, ...[...'WEBP'].map((c) => c.charCodeAt(0)), ...inner]);
}

describe('portraits', () => {
  it('lose camera data and location, whatever the format', () => {
    const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
    expect(text(webp())).toContain('GPSLatitude');
    const clean = stripMetadata(webp());
    expect(text(clean.bytes)).not.toContain('GPS');
    expect(clean.type).toBe('image/webp');
    expect(clean.bytes[20]! & 0x0c).toBe(0);
    const app1 = [...'Exif\0\0GPSLatitude'].map((c) => c.charCodeAt(0));
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, app1.length + 2, ...app1, 0xff, 0xdb, 0, 3, 9, 0xff, 0xda, 0, 2, 7, 7, 0xff, 0xd9, ...app1]);
    expect(text(stripMetadata(jpeg).bytes)).not.toContain('GPS');
    const chunk = (name: string, body: number[]) => [0, 0, 0, body.length, ...[...name].map((c) => c.charCodeAt(0)), ...body, 0, 0, 0, 0];
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [1]), ...chunk('eXIf', app1), ...chunk('tEXt', app1), ...chunk('IEND', [])]);
    expect(text(stripMetadata(png).bytes)).not.toContain('GPS');
  });
  it('refuse files that only pretend to be pictures', () => {
    for (const fake of ['<svg onload=alert(1)>', 'GIF89a', '<html>']) expect(() => stripMetadata(new TextEncoder().encode(fake))).toThrow(/JPEG, PNG, or WebP/);
  });
  it('refuse a storage key that belongs to someone else', async () => {
    await expect(service.commit(w.as('Joel'), { companyId, ops: [{ op: 'editPerson', id: 'joel', set: { photo: `photos/ruth/${'a'.repeat(32)}` } }] })).rejects.toMatchObject({ code: 'photo' });
  });
});

it('a planned day starts at midnight where the company is', () => {
  expect(startOfDay('2027-01-15', 'America/Los_Angeles').toISOString()).toBe('2027-01-15T08:00:00.000Z');
  expect(startOfDay('2027-07-01', 'Asia/Kolkata').toISOString()).toBe('2027-06-30T18:30:00.000Z');
});

it('no timers: wrangler has no cron triggers', () => {
  expect(readFileSync('wrangler.jsonc', 'utf8')).not.toMatch(/crons|triggers/);
});
