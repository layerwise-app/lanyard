import { config } from '~/lanyard.config';
import { Draft, checkChart, circleMessage } from './draft';
import { findCircle } from './query';
import { cleanText, plural } from './text';
import { isDay } from './dates';
import {
  type Chart,
  type FieldKey,
  type Floor,
  type Level,
  OrgError,
  type Patch,
  type Person,
  type Place,
  companyOf,
  fieldKeys,
  fieldNames,
  newId
} from './types';

/** Everything a person can do to a chart. The browser and the server run the
 * same code, so what you see before saving is what gets saved. */
export type Op =
  | { op: 'addPerson'; id: string; person: Partial<Person> & { name: string }; teamId: string; title: string; bossId: string }
  | { op: 'editPerson'; id: string; set: Partial<Person> }
  | { op: 'removePerson'; id: string }
  | { op: 'movePerson'; id: string; teamId: string; bossId: string; was?: Was }
  | { op: 'setTitle'; id: string; title: string }
  | { op: 'setBoss'; id: string; bossId: string; was?: Was }
  | { op: 'addDotted'; id: string; bossId: string; note: string }
  | { op: 'removeDotted'; id: string; bossId: string }
  | { op: 'addSeat'; id: string; teamId: string; title: string }
  | { op: 'removeSeat'; id: string; seatId: string }
  | { op: 'addTeam'; id: string; name: string; parentId: string; leadId: string; about?: string; floor?: Floor | '' }
  | { op: 'editTeam'; id: string; set: { name?: string; about?: string; floor?: Floor | ''; leadId?: string; interim?: string } }
  | { op: 'moveTeam'; id: string; parentId: string; was?: Was }
  | { op: 'removeTeam'; id: string }
  | { op: 'addJob'; id: string; teamId: string; title: string; bossId: string; note?: string; since?: string }
  | { op: 'editJob'; id: string; title?: string; note?: string; teamId?: string }
  | { op: 'removeJob'; id: string }
  | { op: 'fillJob'; id: string; personId: string; name: string }
  | { op: 'setLevel'; field: FieldKey; level: Level }
  | { op: 'editCompany'; name?: string; places?: Place[] };

/** What the mover saw, so a later change by someone else can be pointed out. */
export type Was = { teamId?: string; bossId?: string; parentId?: string };

const blank: Omit<Person, 'id' | 'name'> = {
  kind: 'employee',
  job: '',
  ask: [],
  place: '',
  hours: '',
  start: '',
  languages: [],
  email: '',
  phone: '',
  birthday: '',
  leave: null,
  employeeId: '',
  photo: '',
  photoAlt: '',
  meet: []
};

const list = (value: unknown, max: number, each: number): string[] =>
  Array.isArray(value)
    ? [...new Set(value.map((item) => cleanText(item, each)).filter(Boolean))].slice(0, max)
    : [];

/** Keeps known fields only, as plain text inside the limits. */
export function cleanPerson(input: Partial<Person>): Partial<Person> {
  const out: Partial<Person> = {};
  const has = (key: keyof Person) => input[key] !== undefined;
  const { text } = config.limits;
  if (has('name')) {
    const name = cleanText(input.name, text.name);
    if (!name) throw new OrgError('name', 'Every person needs a name.');
    out.name = name;
  }
  if (has('kind'))
    out.kind =
      input.kind === 'contractor' || input.kind === 'seasonal'
        ? input.kind
        : 'employee';
  if (has('job')) out.job = cleanText(input.job, text.job);
  if (has('ask')) out.ask = list(input.ask, 12, text.phrase);
  if (has('languages')) out.languages = list(input.languages, 12, 40);
  if (has('place')) out.place = cleanText(input.place, 80);
  if (has('hours')) out.hours = cleanText(input.hours, 80);
  if (has('email')) {
    const email = cleanText(input.email, 254).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new OrgError('email', `“${email}” doesn’t look like an email address.`);
    out.email = email;
  }
  if (has('phone')) out.phone = cleanText(input.phone, 40);
  if (has('employeeId')) out.employeeId = cleanText(input.employeeId, 40);
  if (has('start')) {
    if (input.start && !isDay(input.start))
      throw new OrgError('start', 'Write the start date as a real date.');
    out.start = input.start ?? '';
  }
  if (has('birthday')) {
    const value = input.birthday ?? '';
    if (value && !isDay(`2024-${value}`))
      throw new OrgError('birthday', 'Write the birthday as a month and a day.');
    out.birthday = value;
  }
  if (has('leave')) {
    const leave = input.leave;
    if (leave?.until && !isDay(leave.until))
      throw new OrgError('leave', 'Write the date they are back as a real date.');
    out.leave = leave
      ? { until: leave.until ?? '', cover: cleanText(leave.cover, 60) }
      : null;
  }
  if (has('photo')) out.photo = cleanPhoto(input.photo);
  if (has('photoAlt')) out.photoAlt = cleanText(input.photoAlt, 200);
  if (has('meet'))
    out.meet = Array.isArray(input.meet)
      ? input.meet
          .slice(0, 12)
          .map((item) => ({
            id: cleanText(item?.id, 60),
            why: cleanText(item?.why, 200)
          }))
          .filter((item) => item.id)
      : [];
  return out;
}

/** A portrait is a file in public/portraits, an image kept in this browser, or
 * a storage key. Nothing else, so a chart can't load a stranger's address. */
function cleanPhoto(value: unknown): string {
  const photo = String(value ?? '');
  if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(photo))
    return photo;
  if (/^(portraits|photos)\/[A-Za-z0-9/_-]+(\.webp)?$/.test(photo)) return photo;
  return '';
}

const title = (value: string): string => {
  const out = cleanText(value, config.limits.text.title);
  if (!out) throw new OrgError('title', 'Write a job title.');
  return out;
};

const teamName = (value: string): string => {
  const out = cleanText(value, config.limits.text.team);
  if (!out) throw new OrgError('team', 'Every team needs a name.');
  return out;
};

const nodeExists = (d: Draft, id: string) =>
  Boolean(d.get('person', id) ?? d.get('job', id));

const freshId = (d: Draft, id: string) => {
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(id))
    throw new OrgError('id', 'This ID can’t be used.');
  if (nodeExists(d, id) || d.get('team', id))
    throw new OrgError('id', 'This is already in the chart.');
  return id;
};

function setBoss(d: Draft, id: string, bossId: string) {
  const current = d.index.main.get(id);
  if (current?.to === bossId || (!current && !bossId)) return;
  if (current) d.del('line', current.id);
  if (!bossId) return;
  if (!nodeExists(d, bossId))
    throw new OrgError('gone', 'The new boss is no longer in the chart.');
  if (bossId === id) throw new OrgError('circle', circleMessage(d.chart, [id]));
  // A dotted line to the same person would say the same thing twice.
  for (const line of d.index.dotted.get(id) ?? [])
    if (line.to === bossId) d.del('line', line.id);
  d.put('line', { id: newId('l'), from: id, to: bossId, kind: 'main', note: '' });
}

function findRole(d: Draft, teamId: string, name: string): string {
  const found = Object.values(d.chart.role).find(
    (role) => role.teamId === teamId && role.title === name
  );
  if (found) return found.id;
  const id = newId('r');
  d.put('role', { id, teamId, title: name });
  return id;
}

function dropEmptyRole(d: Draft, roleId: string) {
  if (!Object.values(d.chart.seat).some((seat) => seat.roleId === roleId))
    d.del('role', roleId);
}

function sit(d: Draft, id: string, teamId: string, name: string, main: boolean) {
  d.need('team', teamId, 'team');
  const orders = (d.index.teamSeats.get(teamId) ?? []).map((seat) => seat.order);
  d.put('seat', {
    id: newId('s'),
    roleId: findRole(d, teamId, name),
    personId: id,
    main,
    order: Math.max(0, ...orders) + 1
  });
}

function reseat(d: Draft, id: string, teamId: string, name: string) {
  const seat = d.index.mainSeat(id);
  if (!seat) return sit(d, id, teamId, name, true);
  const old = seat.roleId;
  const roleId = findRole(d, teamId, name);
  if (roleId === old) return;
  d.set('seat', seat.id, { roleId });
  dropEmptyRole(d, old);
}

/** The person a newcomer to a team reports to unless someone says otherwise. */
export function defaultBoss(chart: Chart, teamId: string, id = ''): string {
  const seen = new Set<string>();
  for (let team = chart.team[teamId]; team && !seen.has(team.id); team = chart.team[team.parentId]) {
    seen.add(team.id);
    if (team.leadId && team.leadId !== id) return team.leadId;
  }
  return '';
}

/** Reports and leads of someone who goes pass to their own boss. */
function detach(d: Draft, id: string) {
  const { index } = d;
  const boss = index.managerOf(id);
  for (const line of Object.values(d.chart.line)) {
    if (line.from === id || (line.to === id && line.kind === 'dotted'))
      d.del('line', line.id);
  }
  for (const report of index.reportsOf(id)) setBoss(d, report, boss);
  for (const team of Object.values(d.chart.team))
    if (team.leadId === id) d.set('team', team.id, { leadId: '', interim: '' });
  for (const person of Object.values(d.chart.person)) {
    if (person.id === id) continue;
    if (person.leave?.cover === id)
      d.set('person', person.id, { leave: { ...person.leave, cover: '' } });
    if (person.meet.some((item) => item.id === id))
      d.set('person', person.id, {
        meet: person.meet.filter((item) => item.id !== id)
      });
  }
}

function run(d: Draft, op: Op): string {
  const name = (id: string) => d.index.nameOf(id) || 'nobody';
  const team = (id: string) => d.get('team', id)?.name ?? 'no team';
  switch (op.op) {
    case 'addPerson': {
      freshId(d, op.id);
      const person = { ...blank, ...cleanPerson(op.person), id: op.id } as Person;
      d.put('person', person);
      sit(d, op.id, op.teamId, title(op.title || 'No title yet'), true);
      setBoss(d, op.id, op.bossId);
      return `Added ${person.name} to ${team(op.teamId)}`;
    }
    case 'editPerson': {
      const before = d.need('person', op.id, 'person');
      const set = cleanPerson(op.set);
      if (set.leave?.cover && !d.get('person', set.leave.cover))
        set.leave = { ...set.leave, cover: '' };
      if (set.meet) set.meet = set.meet.filter((item) => d.get('person', item.id));
      d.set('person', op.id, set);
      const keys = Object.keys(set).filter(
        (key) =>
          JSON.stringify(set[key as keyof Person]) !==
          JSON.stringify(before[key as keyof Person])
      );
      const what = keys
        .map((key) =>
          key === 'photoAlt'
            ? ''
            : key === 'meet'
              ? 'people to meet'
              : (fieldNames[key as FieldKey]?.toLowerCase() ?? key)
        )
        .filter(Boolean);
      return `Changed ${before.name}: ${what.join(', ') || 'details'}`;
    }
    case 'removePerson': {
      const person = d.need('person', op.id, 'person');
      detach(d, op.id);
      for (const seat of d.index.seatsOf.get(op.id) ?? []) {
        d.del('seat', seat.id);
        dropEmptyRole(d, seat.roleId);
      }
      d.del('person', op.id);
      return `Removed ${person.name}`;
    }
    case 'movePerson': {
      if (!nodeExists(d, op.id))
        throw new OrgError('gone', 'This person is no longer in the chart.');
      d.need('team', op.teamId, 'team');
      if (d.get('job', op.id)) d.set('job', op.id, { teamId: op.teamId });
      else {
        // Moving into a team where they already hold a second role merges both.
        const extra = (d.index.seatsOf.get(op.id) ?? []).find(
          (seat) => !seat.main && d.get('role', seat.roleId)?.teamId === op.teamId
        );
        const mainTitle = d.index.titleOf(op.id);
        if (extra) d.del('seat', extra.id);
        reseat(d, op.id, op.teamId, mainTitle || 'No title yet');
        if (extra) dropEmptyRole(d, extra.roleId);
      }
      setBoss(d, op.id, op.bossId);
      return `Moved ${name(op.id)} to ${team(op.teamId)}${op.bossId ? `, reporting to ${name(op.bossId)}` : ''}`;
    }
    case 'setTitle': {
      const next = title(op.title);
      if (d.get('job', op.id)) {
        d.set('job', op.id, { title: next });
        return `Renamed an open job to ${next}`;
      }
      d.need('person', op.id, 'person');
      const at = d.index.teamOf(op.id);
      if (!at) throw new OrgError('gone', 'This person has no team.');
      reseat(d, op.id, at.id, next);
      return `Changed ${name(op.id)}’s job title to ${next}`;
    }
    case 'setBoss': {
      if (!nodeExists(d, op.id))
        throw new OrgError('gone', 'This person is no longer in the chart.');
      setBoss(d, op.id, op.bossId);
      return op.bossId
        ? `${name(op.id)} now reports to ${name(op.bossId)}`
        : `${name(op.id)} now reports to nobody`;
    }
    case 'addDotted': {
      if (!nodeExists(d, op.id) || !nodeExists(d, op.bossId))
        throw new OrgError('gone', 'This person is no longer in the chart.');
      if (op.id === op.bossId)
        throw new OrgError('circle', circleMessage(d.chart, [op.id]));
      if (d.index.managerOf(op.id) === op.bossId)
        throw new OrgError('double', `${name(op.bossId)} is already the main boss.`);
      if ((d.index.dotted.get(op.id) ?? []).some((line) => line.to === op.bossId))
        throw new OrgError('double', 'This dotted line is already there.');
      d.put('line', {
        id: newId('l'),
        from: op.id,
        to: op.bossId,
        kind: 'dotted',
        note: cleanText(op.note, 200)
      });
      return `${name(op.id)} also reports to ${name(op.bossId)}`;
    }
    case 'removeDotted': {
      for (const line of d.index.dotted.get(op.id) ?? [])
        if (line.to === op.bossId) d.del('line', line.id);
      return `${name(op.id)} no longer has a dotted line to ${name(op.bossId)}`;
    }
    case 'addSeat': {
      d.need('person', op.id, 'person');
      sit(d, op.id, op.teamId, title(op.title), !d.index.mainSeat(op.id));
      return `${name(op.id)} is also ${title(op.title)} in ${team(op.teamId)}`;
    }
    case 'removeSeat': {
      const seat = d.need('seat', op.seatId, 'role');
      if (seat.personId !== op.id || seat.main)
        throw new OrgError('main', 'The main role can only be changed, not removed.');
      d.del('seat', seat.id);
      const role = d.get('role', seat.roleId);
      dropEmptyRole(d, seat.roleId);
      return `${name(op.id)} is no longer ${role?.title ?? 'in this role'}`;
    }
    case 'addTeam': {
      freshId(d, op.id);
      if (op.parentId) d.need('team', op.parentId, 'team');
      if (op.leadId && !nodeExists(d, op.leadId))
        throw new OrgError('gone', 'The lead is no longer in the chart.');
      const orders = (d.index.children.get(op.parentId) ?? []).map((t) => t.order);
      d.put('team', {
        id: op.id,
        name: teamName(op.name),
        parentId: op.parentId,
        leadId: op.leadId,
        about: cleanText(op.about, config.limits.text.job),
        order: Math.max(0, ...orders) + 1,
        floor: op.floor ?? '',
        interim: ''
      });
      return `Added the team ${teamName(op.name)}`;
    }
    case 'editTeam': {
      const before = d.need('team', op.id, 'team');
      if (op.set.leadId && !nodeExists(d, op.set.leadId))
        throw new OrgError('gone', 'The lead is no longer in the chart.');
      d.set('team', op.id, {
        ...(op.set.name !== undefined && { name: teamName(op.set.name) }),
        ...(op.set.about !== undefined && {
          about: cleanText(op.set.about, config.limits.text.job)
        }),
        ...(op.set.floor !== undefined && { floor: op.set.floor }),
        ...(op.set.leadId !== undefined && { leadId: op.set.leadId }),
        ...(op.set.interim !== undefined && {
          interim: isDay(op.set.interim) ? op.set.interim : ''
        })
      });
      return `Changed the team ${before.name}`;
    }
    case 'moveTeam': {
      const moving = d.need('team', op.id, 'team');
      if (op.parentId) {
        d.need('team', op.parentId, 'team');
        if (d.index.teamsBelow(op.id).includes(op.parentId))
          throw new OrgError(
            'inside',
            `${moving.name} can’t move into ${op.parentId === op.id ? 'itself' : `${team(op.parentId)}, which is part of it`}.`
          );
      }
      const orders = (d.index.children.get(op.parentId) ?? []).map((t) => t.order);
      d.set('team', op.id, {
        parentId: op.parentId,
        order: Math.max(0, ...orders) + 1
      });
      // The lead follows the team: they report to whoever leads it now. If
      // they also lead a team above it, they stay where they are.
      const lead = moving.leadId;
      const boss = lead ? defaultBoss(d.chart, op.parentId, lead) : '';
      if (lead && boss && !d.index.below(lead).has(boss) && d.index.teamOf(lead)?.id === op.id)
        setBoss(d, lead, boss);
      return `Moved ${moving.name} into ${op.parentId ? team(op.parentId) : 'the top level'}`;
    }
    case 'removeTeam': {
      const gone = d.need('team', op.id, 'team');
      const { index } = d;
      const members = index.teamSeats.get(op.id) ?? [];
      const jobs = index.teamJobs.get(op.id) ?? [];
      const kids = index.children.get(op.id) ?? [];
      if ((members.length || jobs.length) && !d.get('team', gone.parentId))
        throw new OrgError(
          'full',
          `Move the ${plural(members.length + jobs.length, 'person', 'people')} in ${gone.name} to another team first.`
        );
      for (const kid of kids) d.set('team', kid.id, { parentId: gone.parentId });
      for (const job of jobs) d.set('job', job.id, { teamId: gone.parentId });
      for (const role of Object.values(d.chart.role))
        if (role.teamId === op.id) d.set('role', role.id, { teamId: gone.parentId });
      d.del('team', op.id);
      return `Removed the team ${gone.name}`;
    }
    case 'addJob': {
      freshId(d, op.id);
      d.need('team', op.teamId, 'team');
      const orders = (d.index.teamJobs.get(op.teamId) ?? []).map((job) => job.order);
      d.put('job', {
        id: op.id,
        teamId: op.teamId,
        title: title(op.title),
        note: cleanText(op.note, 200),
        since: op.since && isDay(op.since) ? op.since : '',
        order: Math.max(0, ...orders) + 1
      });
      setBoss(d, op.id, op.bossId);
      return `Opened a job in ${team(op.teamId)}: ${title(op.title)}`;
    }
    case 'editJob': {
      d.need('job', op.id, 'open job');
      if (op.teamId) d.need('team', op.teamId, 'team');
      d.set('job', op.id, {
        ...(op.title !== undefined && { title: title(op.title) }),
        ...(op.note !== undefined && { note: cleanText(op.note, 200) }),
        ...(op.teamId && { teamId: op.teamId })
      });
      return `Changed the open job ${d.need('job', op.id).title}`;
    }
    case 'removeJob': {
      const job = d.need('job', op.id, 'open job');
      detach(d, op.id);
      d.del('job', op.id);
      return `Closed the open job ${job.title}`;
    }
    case 'fillJob': {
      const job = d.need('job', op.id, 'open job');
      freshId(d, op.personId);
      const person = { ...blank, ...cleanPerson({ name: op.name }), id: op.personId } as Person;
      d.put('person', person);
      sit(d, person.id, job.teamId, job.title, true);
      // Everything that pointed at the job now points at the person.
      for (const line of Object.values(d.chart.line)) {
        if (line.from === op.id) d.set('line', line.id, { from: person.id });
        else if (line.to === op.id) d.set('line', line.id, { to: person.id });
      }
      for (const t of Object.values(d.chart.team))
        if (t.leadId === op.id) d.set('team', t.id, { leadId: person.id });
      d.del('job', op.id);
      return `${person.name} takes the open job ${job.title}`;
    }
    case 'setLevel': {
      if (!fieldKeys.includes(op.field) || !['everyone', 'managers', 'admins'].includes(op.level))
        throw new OrgError('level', 'Choose everyone, managers, or admins.');
      d.put('level', { id: op.field, level: op.level });
      return `${fieldNames[op.field]} is now for ${op.level}`;
    }
    case 'editCompany': {
      const company = companyOf(d.chart);
      const name = op.name === undefined ? company.name : cleanText(op.name, 80);
      if (!name) throw new OrgError('name', 'The company needs a name.');
      const places = op.places
        ? op.places
            .slice(0, 60)
            .map((place) => ({
              name: cleanText(place.name, 80),
              tz: cleanText(place.tz, 60)
            }))
            .filter((place) => place.name)
        : company.places;
      d.put('company', { ...company, name, places });
      return op.name !== undefined && op.name !== company.name
        ? `Renamed the company to ${name}`
        : 'Changed the company’s places';
    }
    default:
      throw new OrgError('op', 'Lanyard doesn’t know this change.');
  }
}

export type Applied = { chart: Chart; patches: Patch[]; say: string };

/** Runs changes in order. Either all of them hold or none do. */
export function applyOps(chart: Chart, ops: Op[]): Applied {
  const draft = new Draft(chart);
  const said: string[] = [];
  for (const op of ops) {
    said.push(run(draft, op));
    const circle = findCircle(Object.values(draft.chart.line));
    if (circle) throw new OrgError('circle', circleMessage(draft.chart, circle));
  }
  const problem = checkChart(draft.chart);
  if (problem) throw new OrgError('rule', problem);
  const people = Object.keys(draft.chart.person).length;
  if (people > config.limits.people && people > Object.keys(chart.person).length)
    throw new OrgError(
      'limit',
      `A chart holds up to ${config.limits.people.toLocaleString('en-US')} people.`
    );
  const say =
    said.length === 1 ? said[0]! : `${said[0]}, and ${plural(said.length - 1, 'more change')}`;
  return { chart: draft.chart, patches: draft.patches(), say };
}

