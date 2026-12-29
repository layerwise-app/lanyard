/** A company chart is 8 small tables, each keyed by ID. The browser, the server,
 * the tests, and every export work on this 1 shape. */

export type PersonKind = 'employee' | 'contractor' | 'seasonal';

export type Leave = { until: string; cover: string };

export type Meet = { id: string; why: string };

export type Person = {
  id: string;
  name: string;
  kind: PersonKind;
  /** What they do, in their own words. */
  job: string;
  /** What to ask them about: short phrases they wrote themselves. */
  ask: string[];
  place: string;
  hours: string;
  /** ISO date, like 2026-05-14. */
  start: string;
  languages: string[];
  email: string;
  phone: string;
  /** Month and day only, like 05-14. */
  birthday: string;
  leave: Leave | null;
  employeeId: string;
  /** Portrait: a path in public/, a data URL in this browser, or a storage key. */
  photo: string;
  photoAlt: string;
  /** People a new person should meet, written by their manager. */
  meet: Meet[];
};

export type Floor = 'white' | 'yellow' | 'red' | 'navy';

export type Team = {
  id: string;
  name: string;
  parentId: string;
  /** A person or an open job. */
  leadId: string;
  about: string;
  order: number;
  floor: Floor | '';
  /** The day the lead began filling in, when they are not the real lead. */
  interim: string;
};

/** A job title in a team. Several people can hold the same role. */
export type Role = { id: string; teamId: string; title: string };

/** 1 person in 1 role. Each person has 1 main seat and any number of others. */
export type Seat = {
  id: string;
  roleId: string;
  personId: string;
  main: boolean;
  order: number;
};

/** A job nobody holds yet. It keeps a place in the plan and can have a boss. */
export type Job = {
  id: string;
  teamId: string;
  title: string;
  note: string;
  since: string;
  order: number;
};

export type LineKind = 'main' | 'dotted';

/** Reporting line from a person or open job up to a person or open job. */
export type Line = {
  id: string;
  from: string;
  to: string;
  kind: LineKind;
  note: string;
};

export type Place = { name: string; tz: string };

export type Company = { id: string; name: string; places: Place[] };

export type Level = 'everyone' | 'managers' | 'admins';

export type FieldLevel = { id: FieldKey; level: Level };

/** Person fields whose audience an admin can choose. */
export const fieldKeys = [
  'photo',
  'job',
  'ask',
  'place',
  'hours',
  'start',
  'languages',
  'email',
  'phone',
  'birthday',
  'leave',
  'employeeId'
] as const;
export type FieldKey = (typeof fieldKeys)[number];

export const fieldNames: Record<FieldKey, string> = {
  photo: 'Portrait',
  job: 'Job in their own words',
  ask: 'Ask me about',
  place: 'Place',
  hours: 'Working hours',
  start: 'Start date',
  languages: 'Languages',
  email: 'Email',
  phone: 'Mobile number',
  birthday: 'Birthday',
  leave: 'Leave',
  employeeId: 'Employee ID'
};

export type Tables = {
  company: Company;
  person: Person;
  team: Team;
  role: Role;
  seat: Seat;
  job: Job;
  line: Line;
  level: FieldLevel;
};
export type TableName = keyof Tables;
export const tableNames: TableName[] = [
  'company',
  'person',
  'team',
  'role',
  'seat',
  'job',
  'line',
  'level'
];

export type Chart = { [K in TableName]: Record<string, Tables[K]> };

/** What 1 change did to 1 record. `b: null` made it, `a: null` removed it. */
export type Patch = {
  t: TableName;
  id: string;
  b: Record<string, unknown> | null;
  a: Record<string, unknown> | null;
};

export type Change = {
  id: string;
  seq: number;
  /** ISO time. */
  at: string;
  by: string;
  say: string;
  patches: Patch[];
  /** The change this one undid. */
  undoes?: string;
  /** The change that undid this one. */
  undoneBy?: string;
};

export type MemberRole = 'admin' | 'manager' | 'member';

/** Who is looking at the chart, for field levels and permissions. */
export type Viewer = { role: MemberRole; personId: string };

export class OrgError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'OrgError';
    this.code = code;
  }
}

export function emptyChart(name: string): Chart {
  return {
    company: { company: { id: 'company', name, places: [] } },
    person: {},
    team: {},
    role: {},
    seat: {},
    job: {},
    line: {},
    level: {}
  };
}

export const companyOf = (chart: Chart): Company =>
  chart.company.company ?? { id: 'company', name: '', places: [] };

export function newId(prefix = ''): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  let out = '';
  for (const byte of bytes) out += (byte % 36).toString(36);
  return prefix + out;
}
