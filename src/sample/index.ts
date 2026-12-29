import { today } from '~/org/dates';
import { readCells } from '~/org/import/table';
import { config } from '~/lanyard.config';
import {
  type Change,
  type Chart,
  type Floor,
  type Patch,
  type Person,
  type PersonKind,
  emptyChart
} from '~/org/types';
import jobsCsv from './open-jobs.csv?raw';
import peopleCsv from './people.csv?raw';
import portraits from './portraits.json';
import teamsCsv from './teams.csv?raw';

/** The sample company. Edit people.csv, teams.csv, and open-jobs.csv in any
 * spreadsheet; the README says what each column holds. */
export const sampleName = 'Tolliver Ferries';

export const samplePlaces = [
  { name: 'Astoria Office', tz: 'America/Los_Angeles' },
  { name: 'Astoria Terminal', tz: 'America/Los_Angeles' },
  { name: 'Warrenton Landing', tz: 'America/Los_Angeles' },
  { name: 'Knappa Landing', tz: 'America/Los_Angeles' },
  { name: 'Cathlamet Landing', tz: 'America/Los_Angeles' },
  { name: 'Tongue Point Yard', tz: 'America/Los_Angeles' },
  { name: 'On board', tz: 'America/Los_Angeles' },
  { name: 'Seattle, Washington', tz: 'America/Los_Angeles' },
  { name: 'Halifax, Nova Scotia', tz: 'America/Halifax' },
  { name: 'Honolulu, Hawaii', tz: 'Pacific/Honolulu' }
];

/** People the newcomers should meet, written by their managers. */
const meet: Record<string, Person['meet']> = {
  arlo: [
    { id: 'patrick', why: 'He knows every bolt on the Little Ida. Follow him for your first 2 days.' },
    { id: 'sunniva', why: 'She runs your man overboard drill. You need it before your first charter.' },
    { id: 'bettina', why: 'Hers is the voice on the radio. Say hello in person first.' }
  ],
  wes: [
    { id: 'annika', why: 'She will show you how to stop a log truck without raising your voice.' },
    { id: 'gordon', why: 'Keys, lights, and anything on the dock that breaks.' },
    { id: 'bo', why: 'Your safety gear comes from Bo.' }
  ],
  tilda: [
    { id: 'maren', why: 'You two share the screens and the ticket machines.' },
    { id: 'kaleo', why: 'He is 2 or 3 hours behind us, so call after 9:00 AM.' },
    { id: 'clem', why: 'She made your first-week plan.' },
    { id: 'omar', why: 'Spend 1 foggy evening in Dispatch. You will see why the systems matter.' }
  ]
};

const table = (csv: string): Record<string, string>[] => {
  const [head = [], ...rows] = readCells(csv);
  return rows.map((row) => Object.fromEntries(head.map((key, i) => [key, row[i] ?? ''])));
};

const parts = (value: string) => value.split(';').map((item) => item.trim()).filter(Boolean);

/** Dates can move with the calendar: "today+40" and "month-04" (the 4th of
 * this month) keep the sample fresh. */
function day(value: string, now: string): string {
  const ahead = /^today\+(\d+)$/.exec(value);
  if (ahead)
    return new Date(Date.parse(`${now}T00:00:00Z`) + Number(ahead[1]) * 864e5).toISOString().slice(0, 10);
  const month = /^month-(\d{2})$/.exec(value);
  if (month) return `${now.slice(0, 8)}${month[1]}`;
  return value;
}

export type Sample = { chart: Chart; changes: Change[] };

const made = new Map<string, Sample>();

export function sample(now = today('America/Los_Angeles')): Sample {
  let out = made.get(now);
  if (!out) made.set(now, (out = make(now)));
  return out;
}

function make(now: string): Sample {
  const chart = emptyChart(sampleName);
  chart.company.company!.places = samplePlaces;
  for (const [id, level] of Object.entries(config.levels))
    chart.level[id] = { id: id as keyof typeof config.levels, level };

  const teams = table(teamsCsv);
  const teamId = new Map(teams.map((row) => [row.Name!, row.ID!]));
  const need = (name: string, where: string): string => {
    const id = teamId.get(name);
    if (!id) throw new Error(`${where}: there is no team named “${name}” in teams.csv.`);
    return id;
  };
  teams.forEach((row, order) => {
    chart.team[row.ID!] = {
      id: row.ID!,
      name: row.Name!,
      parentId: row['Part of'] ? need(row['Part of'], `teams.csv, ${row.Name}`) : '',
      leadId: row.Lead!,
      about: row.About!,
      order,
      floor: row['Floor color'] as Floor | '',
      interim: row['Lead filling in since'] ?? ''
    };
  });

  const roleFor = (team: string, title: string): string => {
    const found = Object.values(chart.role).find((role) => role.teamId === team && role.title === title);
    if (found) return found.id;
    const id = `role-${team}-${Object.keys(chart.role).length}`;
    chart.role[id] = { id, teamId: team, title };
    return id;
  };

  const alts = new Map(portraits.map((item) => [item.id, item.alt]));
  table(peopleCsv).forEach((row, order) => {
    const id = row.ID!;
    const where = `people.csv, ${row.Name}`;
    chart.person[id] = {
      id,
      name: row.Name!,
      kind: (row.Kind || 'employee') as PersonKind,
      job: row['Job in their own words']!,
      ask: parts(row['Ask me about']!),
      place: row.Place!,
      hours: row['Working hours']!,
      start: day(row['Start date']!, now),
      languages: parts(row.Languages!),
      email: row.Email!,
      phone: row['Mobile number']!,
      birthday: row.Birthday!,
      leave: row['On leave until']
        ? { until: day(row['On leave until'], now), cover: row['Covered by'] ?? '' }
        : null,
      employeeId: `TF-${String(order + 1).padStart(3, '0')}`,
      photo: row.Portrait ? `portraits/${row.Portrait}` : '',
      photoAlt: row.Portrait ? (alts.get(row.Portrait) ?? '') : '',
      meet: meet[id] ?? []
    };
    const seat = (team: string, title: string, main: boolean) => {
      const key = `seat-${id}${main ? '' : '-2'}`;
      chart.seat[key] = { id: key, roleId: roleFor(need(team, where), title), personId: id, main, order };
    };
    seat(row.Team!, row['Job title']!, true);
    if (row['Second team']) seat(row['Second team'], row['Second job title']!, false);
    if (row.Boss) chart.line[`line-${id}`] = { id: `line-${id}`, from: id, to: row.Boss, kind: 'main', note: '' };
    if (row['Dotted-line boss'])
      chart.line[`dotted-${id}`] = { id: `dotted-${id}`, from: id, to: row['Dotted-line boss'], kind: 'dotted', note: '' };
  });

  table(jobsCsv).forEach((row, order) => {
    const id = row.ID!;
    chart.job[id] = {
      id,
      teamId: need(row.Team!, `open-jobs.csv, ${row['Job title']}`),
      title: row['Job title']!,
      note: row.Note!,
      since: row['Open since']!,
      order
    };
    if (row.Boss) chart.line[`line-${id}`] = { id: `line-${id}`, from: id, to: row.Boss, kind: 'main', note: '' };
  });

  return { chart, changes: history(chart, now) };
}

/** What happened at Tolliver Ferries this year, so that earlier dates have
 * something to show. Worked out backward from the files above. */
function history(chart: Chart, now: string): Change[] {
  const events: Omit<Change, 'seq'>[] = [];
  const event = (id: string, date: string, by: string, say: string, patches: Patch[]) => {
    if (date <= now && patches.length)
      events.push({ id: `sample-${id}`, at: `${date}T17:00:00.000Z`, by, say, patches });
  };
  const born = (t: Patch['t'], id: string): Patch[] => {
    const record = chart[t][id];
    return record ? [{ t, id, b: null, a: { ...record } }] : [];
  };
  const roles = new Set<string>();
  const newcomers = Object.values(chart.person)
    .filter((person) => person.start >= '2026-01-05')
    .sort((a, b) => a.start.localeCompare(b.start));
  const yet = new Set(newcomers.map((person) => person.id));
  for (const person of newcomers) {
    const patches: Patch[] = [...born('person', person.id)];
    for (const seat of Object.values(chart.seat)) {
      if (seat.personId !== person.id) continue;
      const others = Object.values(chart.seat).some(
        (other) => other.roleId === seat.roleId && !newcomers.some((p) => p.id === other.personId)
      );
      if (!others && !roles.has(seat.roleId)) {
        roles.add(seat.roleId);
        patches.push(...born('role', seat.roleId));
      }
      patches.push(...born('seat', seat.id));
    }
    // Lines need both ends: those to a later newcomer are drawn on that day.
    yet.delete(person.id);
    for (const line of Object.values(chart.line))
      if ((line.from === person.id || line.to === person.id) && !yet.has(line.from) && !yet.has(line.to)) patches.push(...born('line', line.id));
    for (const team of Object.values(chart.team))
      if (team.leadId === person.id) patches.push({ t: 'team', id: team.id, b: { leadId: '' }, a: { leadId: person.id } });
    event(`joined-${person.id}`, person.start, 'Clementine Roux', `Added ${person.name} to ${chart.team[chart.role[chart.seat[`seat-${person.id}`]!.roleId]!.teamId]!.name}`, patches);
  }
  if (chart.team.knappa && chart.person.renata && chart.job['job-knappa']) {
    const walter: Person = {
      ...chart.person.renata,
      id: 'walter', name: 'Walter Bloom', job: 'I run Knappa and grow tomatoes behind the ticket booth.', ask: ['tomatoes', 'upriver sailings'],
      place: 'Knappa Landing', start: '1996-04-15', languages: ['English'], email: 'walter.bloom@tolliver.example',
      phone: '', birthday: '', employeeId: 'TF-000', photo: '', photoAlt: '', hours: 'Mon to Fri, 7:00 AM to 3:30 PM'
    };
    const staff = Object.values(chart.line).filter(
      (line) => line.kind === 'main' && line.to === 'renata' && chart.role[chart.seat[`seat-${line.from}`]?.roleId ?? '']?.teamId === 'knappa'
    );
    event('walter', '2026-03-06', 'Adaeze Nwosu', 'Removed Walter Bloom and opened his job', [
      { t: 'person', id: 'walter', b: { ...walter }, a: null },
      { t: 'role', id: 'role-walter', b: { id: 'role-walter', teamId: 'knappa', title: 'Terminal Supervisor' }, a: null },
      { t: 'seat', id: 'seat-walter', b: { id: 'seat-walter', roleId: 'role-walter', personId: 'walter', main: true, order: 0 }, a: null },
      { t: 'line', id: 'line-walter', b: { id: 'line-walter', from: 'walter', to: 'carla', kind: 'main', note: '' }, a: null },
      { t: 'team', id: 'knappa', b: { leadId: 'walter' }, a: { leadId: 'job-knappa' } },
      ...born('job', 'job-knappa'),
      ...born('line', 'line-job-knappa'),
      ...staff.map((line): Patch => ({ t: 'line', id: line.id, b: { to: 'walter' }, a: { to: 'job-knappa' } }))
    ]);
    const second = chart.seat['seat-renata-2'];
    event('renata', '2026-03-09', 'Carla Bianchi', 'Renata Silva fills in at Knappa Landing for a few weeks', [
      ...(second ? [...born('role', second.roleId), ...born('seat', second.id)] : []),
      { t: 'team', id: 'knappa', b: { leadId: 'job-knappa', interim: '' }, a: { leadId: 'renata', interim: chart.team.knappa.interim } },
      ...staff.map((line): Patch => ({ t: 'line', id: line.id, b: { to: 'job-knappa' }, a: { to: 'renata' } }))
    ]);
  }
  event('radar', '2026-10-12', 'Keiko Yamashiro', 'Opened a job in Electrical and Radar: Marine Electrician, Nights', [
    ...born('job', 'job-radar'),
    ...born('line', 'line-job-radar')
  ]);
  event('maren', '2026-11-02', 'Sefa Tuilagi', 'Maren Eklund also reports to Carla Bianchi', born('line', 'dotted-maren'));
  return events
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((item, i) => ({ ...item, seq: i + 1 }));
}
